/**
 * Client state of a guided training session. Saved in localStorage under one key
 * per date, so closing the app (or the phone dying) never loses the session: every
 * finished exercise is also persisted on the server right away.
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
}

const PREFIX = "jamgym:training:";
export const SOUND_KEY = "jamgym:training-sound";

export const storageKey = (date: string) => `${PREFIX}${date}`;

function isSession(value: unknown): value is TrainingSession {
  const s = value as TrainingSession | null;
  return !!s && s.v === 1 && typeof s.date === "string" && Array.isArray(s.items) && Array.isArray(s.progress);
}

export function loadSession(date: string): TrainingSession | null {
  try {
    const raw = window.localStorage.getItem(storageKey(date));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isSession(parsed) && parsed.date === date ? parsed : null;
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
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(PREFIX) || key === storageKey(today)) continue;
      const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
      if (isSession(parsed)) result.push(parsed);
      else window.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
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

export interface UnsyncedEntry {
  index: number;
  item: TrainingItem;
  cardio: CardioEntry | null;
  sets: SetEntry[];
}

/** Entries not yet saved on the server, for exercises the athlete has moved past. */
export function unsyncedEntries(session: TrainingSession): UnsyncedEntry[] {
  return session.items.flatMap((item, i): UnsyncedEntry[] => {
    const p = session.progress[i]!;
    if (item.type === "cardio") {
      return p.cardio && !p.cardioPersisted ? [{ index: i, item, cardio: p.cardio, sets: [] }] : [];
    }
    const ready = isFinished(p) || p.sets.length >= p.targetSets;
    const pending = p.sets.slice(p.persisted);
    return ready && pending.length ? [{ index: i, item, cardio: null, sets: pending }] : [];
  });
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
