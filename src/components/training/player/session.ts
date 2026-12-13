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
}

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
  /** Number of `sets` already saved on the server. */
  persisted: number;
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
  return isSession(parsed) ? withClientId(parsed, key) : null;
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
      ? [{ index: i, item, cardio: null, sets: pending, keys: pending.map((_, n) => `${i}:${p.persisted + n}`) }]
      : [];
  });
}

/** Strength sets and cardio entries not saved yet (any status), for warnings before discarding. */
export function unsavedCount(session: TrainingSession): { sets: number; cardio: number } {
  let sets = 0;
  let cardio = 0;
  session.progress.forEach((p, i) => {
    if (session.items[i]?.type === "cardio") cardio += p.cardio && !p.cardioPersisted ? 1 : 0;
    else sets += Math.max(0, p.sets.length - p.persisted);
  });
  return { sets, cardio };
}

/** "3 series y 1 cardio", or "" when nothing is unsaved. */
export function describeUnsaved({ sets, cardio }: { sets: number; cardio: number }): string {
  const parts = [
    sets ? `${sets} ${sets === 1 ? "serie" : "series"}` : "",
    cardio ? `${cardio} ${cardio === 1 ? "cardio" : "cardios"}` : "",
  ].filter(Boolean);
  return parts.join(" y ");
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
