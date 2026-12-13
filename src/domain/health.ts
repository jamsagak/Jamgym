/**
 * Google Health API → app mapping (pure, no I/O). Shapes follow the v4 REST reference
 * (https://developers.google.com/health/reference/rest): every int64 arrives as a JSON
 * string ("count": "40"), doubles as numbers, durations as "1800s", and civil (local)
 * times as { date: { year, month, day }, time: { hours, minutes, … } } with zero fields
 * omitted. Only the fields the app reads are typed.
 */

export const HEALTH_DATA_TYPES = ["exercise", "steps", "activeMinutes", "restingHr", "sleep", "weight"] as const;
export type HealthDataType = (typeof HEALTH_DATA_TYPES)[number];

export interface HealthTypeSummary {
  ok: boolean;
  /** Rows written (imported sessions, days or weights). */
  imported: number;
  /** Sessions skipped: unknown exercise type or invalid data. */
  skipped?: number;
  /** Watch sessions already logged in the app (linked, not imported). */
  linked?: number;
  error?: string;
}

// ---------------------------------------------------------------------------
// API shapes (subset)
// ---------------------------------------------------------------------------

export interface GhDate {
  year?: number;
  month?: number;
  day?: number;
}

export interface GhCivilDateTime {
  date?: GhDate;
  time?: { hours?: number; minutes?: number; seconds?: number; nanos?: number };
}

export interface GhInterval {
  startTime?: string;
  startUtcOffset?: string;
  endTime?: string;
  endUtcOffset?: string;
  civilStartTime?: GhCivilDateTime;
  civilEndTime?: GhCivilDateTime;
}

export interface GhExercise {
  interval?: GhInterval;
  exerciseType?: string;
  displayName?: string;
  /** Duration without pauses, e.g. "1800s". */
  activeDuration?: string;
  metricsSummary?: {
    caloriesKcal?: number;
    distanceMillimeters?: number;
    steps?: string;
    averageHeartRateBeatsPerMinute?: string;
    averageSpeedMillimetersPerSecond?: number;
    averagePaceSecondsPerMeter?: number;
  };
}

export interface GhSleep {
  interval?: GhInterval;
  type?: string;
  summary?: { minutesAsleep?: string; minutesAwake?: string; minutesInSleepPeriod?: string };
  metadata?: { nap?: boolean; mainSleep?: boolean };
}

export interface GhDailyRestingHeartRate {
  date?: GhDate;
  beatsPerMinute?: string;
}

export interface GhWeight {
  sampleTime?: { physicalTime?: string; utcOffset?: string; civilTime?: GhCivilDateTime };
  weightGrams?: number;
  notes?: string;
}

/** Item of `dataPoints:reconcile` (ReconciledDataPoint). */
export interface GhReconciledDataPoint {
  dataPointName?: string;
  exercise?: GhExercise;
  sleep?: GhSleep;
  dailyRestingHeartRate?: GhDailyRestingHeartRate;
  weight?: GhWeight;
}

/** Item of `dataPoints:dailyRollUp` (DailyRollupDataPoint). */
export interface GhDailyRollupDataPoint {
  civilStartTime?: GhCivilDateTime;
  civilEndTime?: GhCivilDateTime;
  steps?: { countSum?: string };
  activeMinutes?: { activeMinutesRollupByActivityLevel?: { activityLevel?: string; activeMinutesSum?: string }[] };
}

// ---------------------------------------------------------------------------
// Small parsers
// ---------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, "0");

/** int64-as-string (or number) → finite number, else null. */
export function int64(value: string | number | undefined | null): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Google Duration ("1800s", "12.5s") → seconds. */
export function durationSeconds(value: string | undefined | null): number | null {
  const match = value ? /^(-?\d+(?:\.\d+)?)s$/.exec(value.trim()) : null;
  return match ? Number(match[1]) : null;
}

/** `{ year, month, day }` (or a CivilDateTime) → "YYYY-MM-DD", null when incomplete. */
export function civilDateString(value: GhCivilDateTime | GhDate | undefined | null): string | null {
  const d: GhDate | undefined = value && "date" in value ? value.date : (value as GhDate | undefined);
  if (!d?.year || !d.month || !d.day) return null;
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
}

/** "YYYY-MM-DD" → CivilDateTime at midnight (numbers: never leading zeros). */
export function toCivilDateTime(date: string): GhCivilDateTime {
  const [year, month, day] = date.split("-").map(Number);
  return { date: { year, month, day }, time: {} };
}

/** Local calendar date of an RFC 3339 instant shifted by a Google UTC offset ("3600s"). */
export function localDate(instant: string | undefined, utcOffset: string | undefined): string | null {
  if (!instant) return null;
  const ms = Date.parse(instant);
  if (!Number.isFinite(ms)) return null;
  const offset = durationSeconds(utcOffset) ?? 0;
  return new Date(ms + offset * 1000).toISOString().slice(0, 10);
}

/** "users/me/dataTypes/exercise/dataPoints/123" → "123" (stable across `me` and the numeric user id). */
export function dataPointId(name: string | undefined | null): string | null {
  if (!name) return null;
  const marker = "/dataPoints/";
  const at = name.lastIndexOf(marker);
  const id = at >= 0 ? name.slice(at + marker.length) : "";
  return id || null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

// ---------------------------------------------------------------------------
// Exercise sessions
// ---------------------------------------------------------------------------

/**
 * Watch exercise types → seeded cardio exercises (slugs of the shared library). Only
 * the matching seed exercise is used; nothing is ever created. Outdoor running maps to
 * "Correr en cinta" and outdoor biking to "Bicicleta estática" (the library's only run
 * and bike exercises).
 */
export const CARDIO_TYPE_TO_SLUG: Record<string, string> = {
  WALKING: "caminata-al-aire-libre",
  POWER_WALKING: "caminata-al-aire-libre",
  NORDIC_WALKING: "caminata-al-aire-libre",
  RACE_WALKING: "caminata-al-aire-libre",
  DOG_WALKING: "caminata-al-aire-libre",
  STROLLER_WALK: "caminata-al-aire-libre",
  WALK_WITH_WEIGHTS: "caminata-al-aire-libre",
  HIKING: "caminata-al-aire-libre",
  TREADMILL_WALK: "caminata-en-cinta",
  INCLINE_WALK: "caminata-en-cinta",
  RUNNING: "correr-en-cinta",
  TREADMILL: "correr-en-cinta",
  INCLINE_RUN: "correr-en-cinta",
  TRACK_RUN: "correr-en-cinta",
  TRAIL_RUN: "correr-en-cinta",
  STROLLER_RUN: "correr-en-cinta",
  BIKING: "bicicleta-estatica",
  OUTDOOR_BIKE: "bicicleta-estatica",
  STATIONARY_BIKE: "bicicleta-estatica",
  SPINNING: "bicicleta-estatica",
  ASSAULT_BIKE: "bicicleta-estatica",
  ELECTRIC_BIKE: "bicicleta-estatica",
  MOUNTAIN_BIKE: "bicicleta-estatica",
  GRAVEL_BIKING: "bicicleta-estatica",
  ELLIPTICAL: "eliptica",
  ROWING_MACHINE: "remo-ergometro",
  ROWING: "remo-ergometro",
  STAIRCLIMBER: "escaladora",
  JUMPING_ROPE: "saltar-la-cuerda",
};

/** Watch strength sessions: no reps or loads, so they become note-only workouts. */
export const STRENGTH_TYPES = new Set([
  "STRENGTH_TRAINING",
  "WEIGHTLIFTING",
  "WEIGHTS",
  "FREE_WEIGHTS",
  "WEIGHT_MACHINES",
  "FUNCTIONAL_STRENGTH_TRAINING",
  "OLYMPIC_WEIGHTLIFTING",
  "BODY_WEIGHT",
]);

export type ExerciseClass = { kind: "cardio"; slug: string } | { kind: "strength" } | null;

export function classifyExerciseType(type: string | undefined): ExerciseClass {
  if (!type) return null;
  const slug = CARDIO_TYPE_TO_SLUG[type];
  if (slug) return { kind: "cardio", slug };
  return STRENGTH_TYPES.has(type) ? { kind: "strength" } : null;
}

interface SessionBase {
  externalId: string;
  exerciseType: string;
  /** Local date the session started on. */
  performedOn: string;
  startAt: Date;
  endAt: Date;
  durationMin: number;
  avgHeartRate: number | null;
}

export type WatchSession =
  | (SessionBase & { kind: "cardio"; exerciseSlug: string; distanceKm: number | null; speedKmh: number })
  | (SessionBase & { kind: "strength" });

export type SessionSkipReason = "unknown_type" | "invalid";

/**
 * One reconciled exercise data point → a session to import, or why it is skipped.
 * Duration is the active duration (pauses excluded) or else the interval; speed is the
 * reported average, or distance ÷ duration. Values are clamped to what manual logs allow.
 */
export function mapExerciseSession(point: GhReconciledDataPoint): WatchSession | { skip: SessionSkipReason } {
  const ex = point.exercise;
  const externalId = dataPointId(point.dataPointName);
  const kind = classifyExerciseType(ex?.exerciseType);
  if (!ex || !kind) return { skip: "unknown_type" };
  const startMs = Date.parse(ex.interval?.startTime ?? "");
  const endMs = Date.parse(ex.interval?.endTime ?? "");
  if (!externalId || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return { skip: "invalid" };

  const seconds = durationSeconds(ex.activeDuration) ?? (endMs - startMs) / 1000;
  if (!(seconds > 0)) return { skip: "invalid" };
  const durationMin = round2(clamp(seconds / 60, 0.1, 600));
  const performedOn =
    civilDateString(ex.interval?.civilStartTime) ?? localDate(ex.interval?.startTime, ex.interval?.startUtcOffset);
  if (!performedOn) return { skip: "invalid" };

  const metrics = ex.metricsSummary ?? {};
  const hr = int64(metrics.averageHeartRateBeatsPerMinute);
  const base: SessionBase = {
    externalId,
    exerciseType: ex.exerciseType!,
    performedOn,
    startAt: new Date(startMs),
    endAt: new Date(endMs),
    durationMin,
    avgHeartRate: hr !== null && hr > 0 ? Math.round(hr) : null,
  };
  if (kind.kind === "strength") return { ...base, kind: "strength" };

  const distanceKm = metrics.distanceMillimeters && metrics.distanceMillimeters > 0 ? round2(metrics.distanceMillimeters / 1e6) : null;
  let speedKmh = 0;
  if (metrics.averageSpeedMillimetersPerSecond && metrics.averageSpeedMillimetersPerSecond > 0) {
    speedKmh = metrics.averageSpeedMillimetersPerSecond * 0.0036;
  } else if (distanceKm !== null) {
    speedKmh = distanceKm / (seconds / 3600);
  }
  return {
    ...base,
    kind: "cardio",
    exerciseSlug: kind.slug,
    distanceKm: distanceKm !== null ? Math.min(distanceKm, 9999) : null,
    speedKmh: round2(clamp(speedKmh, 0, 40)),
  };
}

/** An app-logged entry the watch session may duplicate. */
export interface AppLogCandidate {
  id: string;
  workoutId: string;
  exerciseSlug: string | null;
  loggedAt: Date;
  /** Strength entries match any watch strength session of the same day. */
  kind: "cardio" | "strength";
  performedOn: string;
}

export const LINK_WINDOW_MIN = 30;

/**
 * Never double-count a session the athlete also logged in the app: a cardio log of the
 * same exercise saved within ±30 min of the watch session (from 30 min before its start
 * to 30 min after its end) is the same session, so the watch session is linked to it
 * instead of imported. A watch strength session links to any app strength workout of
 * the same day (guided sessions save each exercise at a different time).
 */
export function findAppDuplicate(session: WatchSession, candidates: AppLogCandidate[]): AppLogCandidate | null {
  if (session.kind === "strength") {
    return candidates.find((c) => c.kind === "strength" && c.performedOn === session.performedOn) ?? null;
  }
  const from = session.startAt.getTime() - LINK_WINDOW_MIN * 60_000;
  const to = session.endAt.getTime() + LINK_WINDOW_MIN * 60_000;
  return (
    candidates.find(
      (c) => c.kind === "cardio" && c.exerciseSlug === session.exerciseSlug && c.loggedAt.getTime() >= from && c.loggedAt.getTime() <= to,
    ) ?? null
  );
}

export const WATCH_STRENGTH_TITLE = "Fuerza (reloj)";

export function strengthSessionNote(session: WatchSession): string {
  const parts = [`Sesión de fuerza registrada con el reloj: ${Math.round(session.durationMin)} min`];
  if (session.avgHeartRate) parts.push(`FC media ${session.avgHeartRate} lpm`);
  return `${parts.join(", ")}. Sin series ni pesos: regístralos en la app si quieres que cuenten para tu progresión.`;
}

// ---------------------------------------------------------------------------
// Daily metrics
// ---------------------------------------------------------------------------

/** Steps per local day from a `steps` dailyRollUp (windowSizeDays = 1). */
export function stepsByDate(points: GhDailyRollupDataPoint[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of points) {
    const date = civilDateString(p.civilStartTime);
    const steps = int64(p.steps?.countSum);
    if (date && steps !== null) out.set(date, Math.round(steps));
  }
  return out;
}

/** Moderate + vigorous minutes per day from an `active-minutes` dailyRollUp (light minutes are not "active"). */
export function activeMinutesByDate(points: GhDailyRollupDataPoint[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of points) {
    const date = civilDateString(p.civilStartTime);
    const levels = p.activeMinutes?.activeMinutesRollupByActivityLevel;
    if (!date || !levels) continue;
    const minutes = levels
      .filter((l) => l.activityLevel === "MODERATE" || l.activityLevel === "VIGOROUS")
      .reduce((sum, l) => sum + (int64(l.activeMinutesSum) ?? 0), 0);
    out.set(date, Math.round(minutes));
  }
  return out;
}

/**
 * Minutes asleep per wake-up day (the civil end date of each sleep session). Naps are
 * left out; several night sessions on the same day add up. Without a summary the
 * session's length is used.
 */
export function sleepMinutesByDate(points: GhReconciledDataPoint[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { sleep } of points) {
    if (!sleep || sleep.metadata?.nap) continue;
    const date = civilDateString(sleep.interval?.civilEndTime) ?? localDate(sleep.interval?.endTime, sleep.interval?.endUtcOffset);
    if (!date) continue;
    let minutes = int64(sleep.summary?.minutesAsleep);
    if (minutes === null) {
      const start = Date.parse(sleep.interval?.startTime ?? "");
      const end = Date.parse(sleep.interval?.endTime ?? "");
      minutes = Number.isFinite(start) && Number.isFinite(end) && end > start ? (end - start) / 60_000 : null;
    }
    if (minutes !== null && minutes > 0) out.set(date, (out.get(date) ?? 0) + Math.round(minutes));
  }
  return out;
}

export function restingHrByDate(points: GhReconciledDataPoint[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { dailyRestingHeartRate: rhr } of points) {
    const date = civilDateString(rhr?.date);
    const bpm = int64(rhr?.beatsPerMinute);
    if (date && bpm !== null && bpm > 0) out.set(date, Math.round(bpm));
  }
  return out;
}

export interface WatchWeight {
  externalId: string;
  measuredOn: string;
  weightKg: number;
}

/** Weight samples (grams) → kg entries; points without an id use their sample time as id. */
export function weightEntries(points: GhReconciledDataPoint[]): WatchWeight[] {
  const out: WatchWeight[] = [];
  for (const p of points) {
    const w = p.weight;
    if (!w?.weightGrams || w.weightGrams <= 0) continue;
    const measuredOn =
      civilDateString(w.sampleTime?.civilTime) ?? localDate(w.sampleTime?.physicalTime, w.sampleTime?.utcOffset);
    const externalId = dataPointId(p.dataPointName) ?? (w.sampleTime?.physicalTime ? `t:${w.sampleTime.physicalTime}` : null);
    const weightKg = round2(w.weightGrams / 1000);
    if (measuredOn && externalId && weightKg >= 20 && weightKg <= 400) out.push({ externalId, measuredOn, weightKg });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Weight trend
// ---------------------------------------------------------------------------

/**
 * Current body weight: the weigh-in history is the source of truth, the profile value only
 * covers people who never logged a weigh-in.
 */
export function currentBodyweightKg(latestWeighInKg: number | null, profileKg: number | null): number | null {
  return latestWeighInKg ?? profileKg;
}

/** Change from an older weigh-in to the latest one. */
export interface WeightChange {
  kg: number;
  /** Real days between the two weigh-ins. */
  days: number;
  /** The older weigh-in is close enough to the asked span (7 ± 2 or 30 ± 3 days) to call it that. */
  onTarget: boolean;
}

export interface WeightTrend {
  latestKg: number;
  latestOn: string;
  /** Change against the weigh-in closest to 7 / 30 days before the latest, only when it is within tolerance. */
  change7dKg: number | null;
  change30dKg: number | null;
  /**
   * Change against the weigh-in closest to 7 days back, whatever its distance (`days` says the real
   * span: "11 días", never a false "7 días"). Null without an older weigh-in.
   */
  change7d: WeightChange | null;
  /** Same for 30 days, from a different weigh-in than change7d and at least 3 weeks back; else null. */
  change30d: WeightChange | null;
  entries: number;
}

const SPAN_TOLERANCE: Record<7 | 30, number> = { 7: 2, 30: 3 };

function daysApart(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Trend from weigh-ins (any order). Several entries on one day: the last one wins. */
export function weightTrend(logs: { measuredOn: string; weightKg: number }[]): WeightTrend | null {
  if (logs.length === 0) return null;
  const sorted = [...logs].sort((a, b) => (a.measuredOn < b.measuredOn ? -1 : a.measuredOn > b.measuredOn ? 1 : 0));
  const latest = sorted.at(-1)!;
  // One weigh-in per day (the last of the day), older than the latest one.
  const older = [...new Map(sorted.map((l) => [l.measuredOn, l])).values()].filter((l) => l.measuredOn < latest.measuredOn);
  const closestTo = (span: 7 | 30, skip?: string) => {
    let best: { measuredOn: string; weightKg: number; days: number } | null = null;
    for (const l of older) {
      if (l.measuredOn === skip) continue;
      const days = daysApart(l.measuredOn, latest.measuredOn);
      // Ties go to the older weigh-in (the full span).
      if (!best || Math.abs(days - span) < Math.abs(best.days - span) || (Math.abs(days - span) === Math.abs(best.days - span) && days > best.days)) {
        best = { ...l, days };
      }
    }
    return best && { kg: round2(latest.weightKg - best.weightKg), days: best.days, onTarget: Math.abs(best.days - span) <= SPAN_TOLERANCE[span], on: best.measuredOn };
  };
  const week = closestTo(7);
  const monthRaw = closestTo(30, week?.on);
  const month = monthRaw && monthRaw.days >= 21 ? monthRaw : null;
  const strip = (c: typeof week) => (c ? { kg: c.kg, days: c.days, onTarget: c.onTarget } : null);
  return {
    latestKg: latest.weightKg,
    latestOn: latest.measuredOn,
    change7dKg: week?.onTarget ? week.kg : null,
    change30dKg: month?.onTarget ? month.kg : null,
    change7d: strip(week),
    change30d: strip(month),
    entries: sorted.length,
  };
}
