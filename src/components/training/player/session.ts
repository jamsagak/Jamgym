/**
 * Client state of a guided training session. Saved in localStorage under one key
 * per date, so closing the app (or the phone dying) never loses the session: every
 * finished exercise is also persisted on the server right away. A session ended while
 * something is still unsaved (offline) moves to the outbox and is saved when the
 * connection is back (see sync.ts flushOutbox).
 */
import type { TrainingItem, TrainingPlan } from "@/server/training/service";
import { formatDecimal } from "@/lib/formatNumber";

export type Phase = "warmup" | "exercise" | "rest" | "finish";

export interface SetEntry {
  weightKg: number;
  reps: number;
  rpe: number | null;
  /**
   * Stable id of a logged set ("<exercise index>:<ordinal>"), sent as its client key: edits and
   * deletes address the saved set by it. Sets stored before edits existed get it when loaded.
   */
  key?: string;
}

/** A correction to a set already saved on the server, waiting to be sent (by its key). */
export type SetOp =
  | { kind: "edit"; key: string; weightKg: number; reps: number; rpe: number | null }
  | { kind: "delete"; key: string };

export interface CardioEntry {
  durationMin: number;
  speedKmh: number;
  inclinePct: number;
  rpe: number | null;
}

export interface ExerciseProgress {
  /** done/skipped once the athlete moves on; an extra set reopens it as pending. */
  status: "pending" | "done" | "skipped";
  targetSets: number;
  sets: SetEntry[];
  /** Number of `sets` already saved on the server (always the first ones). */
  persisted: number;
  /** Next set ordinal for keys; never reused, so a deleted set's key never comes back. */
  seq?: number;
  /** Input values for the next set (prefilled from the recommendation, then from the last set). */
  draft: SetEntry;
  cardio: CardioEntry | null;
  cardioPersisted: boolean;
}

export interface TrainingSession {
  v: 1;
  /**
   * Random id of the session. The server keys the session's workout and every entry by it,
   * so a retried save (lost response, offline queue) never duplicates anything.
   */
  clientId: string;
  date: string;
  dayOfWeek: number;
  dayName: string;
  title: string;
  /** Snapshot of the plan when the session started (prescriptions stay stable on resume). */
  items: TrainingItem[];
  streakBefore: number;
  phase: Phase;
  index: number;
  progress: ExerciseProgress[];
  workoutId: string | null;
  startedAt: number;
  finishedAt: number | null;
  /** Rest timer: absolute end time (Date.now based), so it survives a locked screen. */
  restEndsAt: number | null;
  restTotalSec: number;
  warmupChecked: string[];
  /** Edits and deletes of saved sets not sent yet (in order; one per key). */
  setOps?: SetOp[];
  /** Outbox only: the "¿Cómo te sentiste?" note to save once the session is synced. */
  closingNotes?: string;
  /** Outbox only: why the last save failed for a reason other than the connection. */
  saveError?: string | null;
}

const PREFIX = "jamgym:training:";
const OUTBOX_PREFIX = "jamgym:training-outbox:";
export const SOUND_KEY = "jamgym:training-sound";

export const storageKey = (date: string) => `${PREFIX}${date}`;
const outboxKey = (clientId: string) => `${OUTBOX_PREFIX}${clientId}`;

export function newClientId(): string {
  return crypto.randomUUID();
}

function isSession(value: unknown): value is TrainingSession {
  const s = value as TrainingSession | null;
  return !!s && s.v === 1 && typeof s.date === "string" && Array.isArray(s.items) && Array.isArray(s.progress);
}

/** Sessions saved before client ids existed get one, stored right away so retries reuse it. */
function withClientId(session: TrainingSession, key: string): TrainingSession {
  if (typeof session.clientId === "string" && session.clientId) return session;
  const upgraded = { ...session, clientId: newClientId() };
  try {
    window.localStorage.setItem(key, JSON.stringify(upgraded));
  } catch {
    // ignore: the id is regenerated next time, before anything new is saved with it
  }
  return upgraded;
}

function readSession(key: string): TrainingSession | null {
  const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
  return isSession(parsed) ? withClientId({ ...parsed, progress: parsed.progress.map(withSetKeys) }, key) : null;
}

/**
 * Gives every logged set its key: sets appended before keys were stored are keyed by their
 * position, which is exactly the key they were (or will be) saved with, since nothing could
 * be removed back then.
 */
export function withSetKeys(p: ExerciseProgress, index: number): ExerciseProgress {
  const seq = Math.max(p.seq ?? 0, p.sets.length);
  if (p.seq === seq && p.sets.every((s) => s.key)) return p;
  return { ...p, seq, sets: p.sets.map((s, n) => (s.key ? s : { ...s, key: `${index}:${n}` })) };
}

/** The set's key (sets always have one once loaded; the fallback mirrors withSetKeys). */
const keyOf = (s: SetEntry, index: number, n: number) => s.key ?? `${index}:${n}`;

/** Appends a logged set with the next key of its exercise. */
export function appendSet(p: ExerciseProgress, index: number, entry: SetEntry): ExerciseProgress {
  const keyed = withSetKeys(p, index);
  const seq = keyed.seq ?? keyed.sets.length;
  const set = { weightKg: entry.weightKg, reps: entry.reps, rpe: entry.rpe, key: `${index}:${seq}` };
  return { ...keyed, sets: [...keyed.sets, set], seq: seq + 1 };
}

/** Queues `op` for a saved set, replacing what was queued for the same key. */
function queueOp(ops: SetOp[] | undefined, op: SetOp): SetOp[] {
  return [...(ops ?? []).filter((o) => o.key !== op.key), op];
}

const sameValues = (a: Pick<SetEntry, "weightKg" | "reps" | "rpe">, b: Pick<SetEntry, "weightKg" | "reps" | "rpe">) =>
  a.weightKg === b.weightKg && a.reps === b.reps && (a.rpe ?? null) === (b.rpe ?? null);

/**
 * Corrects a logged set (TR-13). Unsaved sets just change on the phone; a saved one also queues
 * an edit for the server, which updates it by key.
 */
export function editLoggedSet(
  session: TrainingSession,
  exercise: number,
  setIndex: number,
  values: Pick<SetEntry, "weightKg" | "reps" | "rpe">,
): TrainingSession {
  const p = withSetKeys(session.progress[exercise]!, exercise);
  const set = p.sets[setIndex];
  if (!set || sameValues(set, values)) return session;
  const sets = p.sets.map((s, n) => (n === setIndex ? { ...s, weightKg: values.weightKg, reps: values.reps, rpe: values.rpe } : s));
  const saved = setIndex < p.persisted;
  return {
    ...session,
    progress: session.progress.map((x, i) => (i === exercise ? { ...p, sets } : x)),
    setOps: saved ? queueOp(session.setOps, { kind: "edit", key: set.key!, ...values }) : session.setOps,
  };
}

/**
 * Removes a logged set (TR-13). A saved one also queues a delete, so the server drops it and
 * gives back what it earned. An exercise left with no sets is pending again.
 */
export function deleteLoggedSet(session: TrainingSession, exercise: number, setIndex: number): TrainingSession {
  const p = withSetKeys(session.progress[exercise]!, exercise);
  const set = p.sets[setIndex];
  if (!set) return session;
  const saved = setIndex < p.persisted;
  const sets = p.sets.filter((_, n) => n !== setIndex);
  const status = p.status === "done" && sets.length === 0 ? "pending" : p.status;
  return {
    ...session,
    progress: session.progress.map((x, i) =>
      i === exercise ? { ...p, sets, status, persisted: saved ? p.persisted - 1 : p.persisted } : x,
    ),
    setOps: saved ? queueOp(session.setOps, { kind: "delete", key: set.key! }) : session.setOps,
  };
}

/**
 * After the server saved `sent` (an exercise's sets, by key): marks them saved. A set edited
 * or deleted on the phone while the request was in flight queues that change for the server.
 */
export function markSetsSaved(session: TrainingSession, exercise: number, sent: { keys: string[]; sets: SetEntry[] }): TrainingSession {
  const p = withSetKeys(session.progress[exercise]!, exercise);
  const saved = new Set([...p.sets.slice(0, p.persisted).map((s) => s.key!), ...sent.keys]);
  let persisted = 0;
  while (persisted < p.sets.length && saved.has(p.sets[persisted]!.key!)) persisted++;
  let setOps = session.setOps;
  sent.keys.forEach((key, n) => {
    const local = p.sets.find((s) => s.key === key);
    if (!local) setOps = queueOp(setOps, { kind: "delete", key });
    else if (!sameValues(local, sent.sets[n]!)) setOps = queueOp(setOps, { kind: "edit", key, weightKg: local.weightKg, reps: local.reps, rpe: local.rpe });
  });
  return { ...session, setOps, progress: session.progress.map((x, i) => (i === exercise ? { ...p, persisted } : x)) };
}

export function loadSession(date: string): TrainingSession | null {
  try {
    const session = readSession(storageKey(date));
    return session && session.date === date ? session : null;
  } catch {
    return null;
  }
}

export function saveSession(session: TrainingSession): void {
  try {
    window.localStorage.setItem(storageKey(session.date), JSON.stringify(session));
  } catch {
    // Storage full or disabled: the server copy still has every finished exercise.
  }
}

export function clearSession(date: string): void {
  try {
    window.localStorage.removeItem(storageKey(date));
  } catch {
    // ignore
  }
}

/** Sessions saved on other dates (left unfinished), oldest first. */
export function staleSessions(today: string): TrainingSession[] {
  const result: TrainingSession[] = [];
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i));
    for (const key of keys) {
      if (!key?.startsWith(PREFIX) || key === storageKey(today)) continue;
      const session = readSession(key);
      if (session) result.push(session);
      else window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * "Terminar" with something still unsaved: the session leaves its date slot (so a new one
 * can start today) and waits in the outbox, with the closing note, until it is saved.
 */
export function moveToOutbox(session: TrainingSession, notes: string): void {
  saveOutbox({ ...session, closingNotes: notes, saveError: null });
  clearSession(session.date);
}

export function saveOutbox(session: TrainingSession): void {
  try {
    window.localStorage.setItem(outboxKey(session.clientId), JSON.stringify(session));
  } catch {
    // Storage full or disabled: nothing more can be kept on this device.
  }
}

export function removeFromOutbox(clientId: string): void {
  try {
    window.localStorage.removeItem(outboxKey(clientId));
  } catch {
    // ignore
  }
}

/** Ended sessions still waiting to be saved, oldest first. */
export function outboxSessions(): TrainingSession[] {
  const result: TrainingSession[] = [];
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i));
    for (const key of keys) {
      if (!key?.startsWith(OUTBOX_PREFIX)) continue;
      const session = readSession(key);
      if (session) result.push(session);
      else window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.startedAt - b.startedAt);
}

function initialProgress(item: TrainingItem): ExerciseProgress {
  const s = item.strength;
  return {
    status: "pending",
    targetSets: s?.sets ?? 1,
    sets: [],
    persisted: 0,
    draft: { weightKg: s?.weightKg ?? 0, reps: s?.targetReps ?? 10, rpe: null },
    cardio: null,
    cardioPersisted: false,
  };
}

export function createSession(plan: TrainingPlan, now: number): TrainingSession {
  return {
    v: 1,
    clientId: newClientId(),
    date: plan.date,
    dayOfWeek: plan.dayOfWeek,
    dayName: plan.dayName,
    title: plan.title,
    items: plan.items,
    streakBefore: plan.streak,
    phase: "warmup",
    index: 0,
    progress: plan.items.map(initialProgress),
    workoutId: null,
    startedAt: now,
    finishedAt: null,
    restEndsAt: null,
    restTotalSec: 0,
    warmupChecked: [],
  };
}

export const isFinished = (p: ExerciseProgress) => p.status !== "pending";

/** Next pending exercise after `from` (wrapping around), or null when everything is done/skipped. */
export function nextPendingIndex(session: TrainingSession, from: number): number | null {
  const n = session.progress.length;
  for (let step = 1; step <= n; step++) {
    const i = (from + step) % n;
    if (!isFinished(session.progress[i]!)) return i;
  }
  return null;
}

/**
 * Ends the exercise the athlete was in the middle of: a pending exercise with logged sets
 * becomes "skipped", so its sets are kept and saved as a partial exercise.
 */
export function closePartialExercises(session: TrainingSession): TrainingSession {
  return {
    ...session,
    progress: session.progress.map((p) => (p.status === "pending" && p.sets.length > 0 ? { ...p, status: "skipped" } : p)),
  };
}

export interface UnsyncedEntry {
  index: number;
  item: TrainingItem;
  cardio: CardioEntry | null;
  sets: SetEntry[];
  /**
   * One key per set ("<exercise index>:<set ordinal>"), or one for the cardio entry
   * ("<exercise index>:cardio"): stable across retries, so the server skips what it already has.
   */
  keys: string[];
}

/** Entries not yet saved on the server, for exercises the athlete has moved past. */
export function unsyncedEntries(session: TrainingSession): UnsyncedEntry[] {
  return session.items.flatMap((item, i): UnsyncedEntry[] => {
    const p = session.progress[i]!;
    if (item.type === "cardio") {
      return p.cardio && !p.cardioPersisted ? [{ index: i, item, cardio: p.cardio, sets: [], keys: [`${i}:cardio`] }] : [];
    }
    const ready = isFinished(p) || p.sets.length >= p.targetSets;
    const pending = p.sets.slice(p.persisted);
    return ready && pending.length
      ? [
          {
            index: i,
            item,
            cardio: null,
            sets: pending.map(({ weightKg, reps, rpe }) => ({ weightKg, reps, rpe })),
            keys: pending.map((s, n) => keyOf(s, i, p.persisted + n)),
          },
        ]
      : [];
  });
}

/** Corrections of saved sets still to send. */
export const pendingSetOps = (session: TrainingSession): SetOp[] => session.setOps ?? [];

/** Anything the server still has to receive: finished exercises or corrections. */
export const needsSync = (session: TrainingSession): boolean =>
  unsyncedEntries(session).length > 0 || pendingSetOps(session).length > 0;

/** Strength sets, cardio entries and set corrections not saved yet (any status), for warnings before discarding. */
export function unsavedCount(session: TrainingSession): { sets: number; cardio: number; changes: number } {
  let sets = 0;
  let cardio = 0;
  session.progress.forEach((p, i) => {
    if (session.items[i]?.type === "cardio") cardio += p.cardio && !p.cardioPersisted ? 1 : 0;
    else sets += Math.max(0, p.sets.length - p.persisted);
  });
  return { sets, cardio, changes: pendingSetOps(session).length };
}

/** "3 series, 1 cardio y 1 corrección", or "" when nothing is unsaved. */
export function describeUnsaved({ sets, cardio, changes = 0 }: { sets: number; cardio: number; changes?: number }): string {
  const parts = [
    sets ? `${sets} ${sets === 1 ? "serie" : "series"}` : "",
    cardio ? `${cardio} ${cardio === 1 ? "cardio" : "cardios"}` : "",
    changes ? `${changes} ${changes === 1 ? "corrección" : "correcciones"}` : "",
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}` : (parts[0] ?? "");
}

export interface SessionTotals {
  sets: number;
  volumeKg: number;
}

export function sessionTotals(session: TrainingSession): SessionTotals {
  let sets = 0;
  let volume = 0;
  for (const p of session.progress) {
    sets += p.sets.length;
    for (const s of p.sets) volume += s.weightKg * s.reps;
  }
  return { sets, volumeKg: Math.round(volume * 100) / 100 };
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

export const fmtKg = (n: number) => `${formatDecimal(n)} kg`;
