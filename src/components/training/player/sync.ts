"use client";

import { finishWorkoutSessionAction, logSessionExerciseAction, reviseSessionSetsAction } from "@/app/actions";
import type { UnlockedAchievement } from "@/server/gamification/service";
import {
  closePartialExercises,
  markSetsSaved,
  outboxSessions,
  pendingSetOps,
  removeFromOutbox,
  saveOutbox,
  unsyncedEntries,
  type SetOp,
  type TrainingSession,
} from "./session";

export const OFFLINE_MESSAGE = "Guardaremos tu sesión cuando vuelvas a tener conexión.";

export interface SyncResult {
  unlocked: UnlockedAchievement[];
  /** Why the save stopped (null when everything was saved). */
  error: string | null;
  /** The request never reached the server (no connection): retry later, nothing was rejected. */
  offline: boolean;
}

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/**
 * Saves every finished-but-unsaved exercise, one at a time and in order: the first
 * call creates the session's workout and the rest append to it. Then sends the corrections of
 * saved sets (edits and deletes by key). `get` must return the latest session (it changes
 * while requests are in flight); `update` applies a change.
 * Never throws: a network failure returns `offline` and keeps the entries for a retry.
 * Retrying is safe: the session id and entry keys make the server skip what it already has,
 * and a correction by key applied twice changes nothing more.
 */
export async function syncSession(
  get: () => TrainingSession | null,
  update: (fn: (s: TrainingSession) => TrainingSession) => void,
): Promise<SyncResult> {
  const unlocked: UnlockedAchievement[] = [];
  for (let guard = 0; guard < 50; guard++) {
    const session = get();
    if (!session) break;
    const [entry] = unsyncedEntries(session);
    if (!entry) {
      const ops = pendingSetOps(session);
      if (!ops.length) break;
      const revised = await sendSetOps(session, ops, update);
      unlocked.push(...revised.unlocked);
      if (revised.error) return { unlocked, error: revised.error, offline: revised.offline };
      continue;
    }
    if (isOffline()) return { unlocked, error: OFFLINE_MESSAGE, offline: true };
    let result: Awaited<ReturnType<typeof logSessionExerciseAction>>;
    try {
      result = await logSessionExerciseAction({
        workoutId: session.workoutId,
        title: session.title,
        clientSessionId: session.clientId,
        performedOn: session.date,
        entryKeys: entry.keys,
        ...(entry.cardio
          ? { cardio: { exerciseId: entry.item.exerciseId, ...entry.cardio } }
          : { strength: { exerciseId: entry.item.exerciseId, sets: entry.sets } }),
      });
    } catch {
      return { unlocked, error: OFFLINE_MESSAGE, offline: true };
    }
    if (!result.ok) return { unlocked, error: result.error, offline: false };
    unlocked.push(...result.data.unlocked);
    update((s) => {
      const next = { ...s, workoutId: result.data.workoutId };
      return entry.cardio
        ? { ...next, progress: next.progress.map((p, i) => (i === entry.index ? { ...p, cardioPersisted: true } : p)) }
        : markSetsSaved(next, entry.index, { keys: entry.keys, sets: entry.sets });
    });
  }
  return { unlocked, error: null, offline: false };
}

/**
 * Sends the queued corrections of saved sets in one request. Sent ops leave the queue (a newer
 * one queued meanwhile for the same key stays). Without a workout there is nothing to correct.
 */
async function sendSetOps(
  session: TrainingSession,
  ops: SetOp[],
  update: (fn: (s: TrainingSession) => TrainingSession) => void,
): Promise<SyncResult> {
  const drop = (s: TrainingSession) => ({ ...s, setOps: (s.setOps ?? []).filter((o) => !ops.includes(o)) });
  if (!session.workoutId) {
    update(drop);
    return { unlocked: [], error: null, offline: false };
  }
  if (isOffline()) return { unlocked: [], error: OFFLINE_MESSAGE, offline: true };
  let result: Awaited<ReturnType<typeof reviseSessionSetsAction>>;
  try {
    result = await reviseSessionSetsAction({
      workoutId: session.workoutId,
      edits: ops.flatMap((o) => (o.kind === "edit" ? [{ key: o.key, weightKg: o.weightKg, reps: o.reps, rpe: o.rpe }] : [])),
      deletes: ops.flatMap((o) => (o.kind === "delete" ? [o.key] : [])),
    });
  } catch {
    return { unlocked: [], error: OFFLINE_MESSAGE, offline: true };
  }
  if (!result.ok) return { unlocked: [], error: result.error, offline: false };
  // A workout left empty was removed: the next saved set starts a new one for this session.
  update((s) => ({ ...drop(s), workoutId: result.data.workoutId }));
  return { unlocked: result.data.unlocked, error: null, offline: false };
}

export type FinishResult =
  | { status: "saved"; unlocked: UnlockedAchievement[]; workoutId: string | null }
  | { status: "offline"; unlocked: UnlockedAchievement[] }
  | { status: "error"; unlocked: UnlockedAchievement[]; error: string };

/**
 * Saves what is left of a stored session (on its own date) and closes it with `notes`.
 * `persist` stores every progress step, so nothing saved is sent twice and nothing unsaved is
 * lost when it stops halfway. `saved` with a null workoutId: there was nothing to save.
 */
export async function finishStoredSession(
  session: TrainingSession,
  notes: string,
  persist: (s: TrainingSession) => void,
): Promise<FinishResult> {
  // Like finishing from the player: the sets of the exercise left halfway are saved, not dropped.
  let current = closePartialExercises(session);
  if (current.progress.some((p, i) => p !== session.progress[i])) persist(current);
  const sync = await syncSession(
    () => current,
    (fn) => {
      current = fn(current);
      persist(current);
    },
  );
  const { unlocked } = sync;
  if (sync.offline) return { status: "offline", unlocked };
  if (sync.error) return { status: "error", unlocked, error: sync.error };
  if (!current.workoutId) return { status: "saved", unlocked, workoutId: null };
  try {
    const result = await finishWorkoutSessionAction({ workoutId: current.workoutId, notes: notes.trim() || undefined });
    if (!result.ok) return { status: "error", unlocked, error: result.error };
  } catch {
    return { status: "offline", unlocked };
  }
  return { status: "saved", unlocked, workoutId: current.workoutId };
}

export interface FlushedSession {
  session: TrainingSession;
  result: FinishResult;
}

let flushing: Promise<FlushedSession[]> | null = null;

/** Fired on window whenever the outbox changes, so banners can re-read it. */
export const OUTBOX_EVENT = "jamgym:training-outbox";

/**
 * Saves the outbox: every ended session still waiting (offline when it ended). Sessions
 * whose last save was rejected (saveError) wait for the athlete's "Reintentar" in Hoy.
 * One flush at a time per tab; the server makes concurrent ones (other tabs) harmless.
 */
export function flushOutbox(): Promise<FlushedSession[]> {
  if (flushing) return flushing;
  flushing = (async () => {
    const done: FlushedSession[] = [];
    for (const session of outboxSessions()) {
      if (session.saveError) continue;
      if (isOffline()) break;
      const result = await finishStoredSession(session, session.closingNotes ?? "", saveOutbox);
      if (result.status === "offline") break;
      if (result.status === "saved") removeFromOutbox(session.clientId);
      else {
        const latest = outboxSessions().find((s) => s.clientId === session.clientId) ?? session;
        saveOutbox({ ...latest, saveError: result.error });
      }
      done.push({ session, result });
    }
    if (done.length) window.dispatchEvent(new Event(OUTBOX_EVENT));
    return done;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}
