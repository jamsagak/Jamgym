/**
 * Plausibility rules for logged training: what a log may contain before it earns XP,
 * records and achievements. Pure: the workouts service enforces them on every write
 * (player, manual form and coach) and the guided player checks them before a set is
 * accepted, so a typo is fixed on the spot instead of blocking the save queue.
 */
import { addDays } from "./dates";
import { epley1RM } from "./oneRepMax";
import { formatDecimal } from "@/lib/formatNumber";

/** Workouts can be logged for today and the previous 7 days. */
export const MAX_BACKDATE_DAYS = 7;
/** Reps per set; timed holds log seconds instead. */
export const MAX_REPS = 100;
export const MAX_HOLD_SECONDS = 600;
/** Heaviest load accepted for one set. */
export const MAX_SET_WEIGHT_KG = 500;
/**
 * A set more than this multiple of the athlete's best (weight or estimated 1RM) is treated as
 * a typo, as long as it is also at least JUMP_MIN_KG above that best (light dumbbells can
 * legitimately triple: 4 kg → 12 kg).
 */
export const MAX_JUMP_RATIO = 2.5;
export const JUMP_MIN_KG = 20;
/** Estimated 1RM ceiling for the first weighted log of an exercise (no history to compare). */
export const FIRST_LOG_MAX_E1RM_KG = 500;
/**
 * Sets of one exercise on one day, across every log of that day (a real session rarely
 * passes 8). Per-set checks alone let one request carry 30 × 30 maxed-out sets.
 */
export const MAX_SETS_PER_EXERCISE_PER_DAY = 12;
/**
 * Strength XP one day can earn across every log (about 40 t of volume; a real session earns
 * 500-900). Bounds what a ratcheted series of plausible-looking logs can farm.
 */
export const MAX_STRENGTH_XP_PER_DAY = 4000;
/** Shorter cardio logs are saved but earn no XP, records or mission progress. */
export const MIN_CARDIO_MINUTES = 3;
/** Minutes of one cardio log that count toward XP. */
export const MAX_CARDIO_XP_MINUTES = 180;

/** True for a real calendar date in `YYYY-MM-DD` form (rejects 2026-02-31). */
export function isRealDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
}

/** Oldest date a workout may be logged on, given today. */
export function earliestLogDate(today: string): string {
  return addDays(today, -MAX_BACKDATE_DAYS);
}

/** Why a workout cannot be logged on `date`, or null when it can. */
export function logDateError(date: string, today: string): string | null {
  if (!isRealDate(date)) return "Esa fecha no existe. Revisa el día y el mes.";
  if (date > today) return "No puedes registrar entrenamientos en el futuro.";
  if (date < earliestLogDate(today)) {
    return `Solo puedes registrar entrenamientos de los últimos ${MAX_BACKDATE_DAYS} días.`;
  }
  return null;
}

/** Floors a load to the exercise's weight step (0.5 kg when it has none), so 100,01 kg reads 100 kg. */
export function roundToIncrement(weightKg: number, incrementKg: number): number {
  const step = incrementKg > 0 ? incrementKg : 0.5;
  const floored = Math.floor(weightKg / step + 1e-9) * step;
  return Math.round(floored * 100) / 100;
}

export interface SetBests {
  /** Heaviest load logged before, null when never logged with load. */
  maxWeightKg: number | null;
  /** Best estimated 1RM logged before, null when never logged with load. */
  maxE1rm: number | null;
}

/**
 * Why a strength set is not plausible, or null when it is. `timed`: reps are seconds.
 * Compares against the bests logged BEFORE this log, so the athlete can raise a weight by
 * up to 2.5× per log but cannot jump from 60 kg to 1000 kg (or 60 kg × 10 to 60 kg × 100).
 */
export function strengthSetError(
  set: { weightKg: number; reps: number },
  bests: SetBests,
  { exerciseName, timed = false }: { exerciseName: string; timed?: boolean },
): string | null {
  const limit = timed ? MAX_HOLD_SECONDS : MAX_REPS;
  if (!(set.reps >= 1) || set.reps > limit) {
    return timed
      ? `Revisa los segundos en ${exerciseName}: el máximo por serie es ${MAX_HOLD_SECONDS}.`
      : `Revisa las repeticiones en ${exerciseName}: el máximo por serie es ${MAX_REPS}.`;
  }
  if (!(set.weightKg >= 0) || set.weightKg > MAX_SET_WEIGHT_KG) {
    return `Revisa el peso en ${exerciseName}: el máximo por serie es ${MAX_SET_WEIGHT_KG} kg.`;
  }
  if (set.weightKg === 0) return null;

  const jumped = (value: number, best: number | null) =>
    best !== null && best > 0 && value > best * MAX_JUMP_RATIO && value - best >= JUMP_MIN_KG;
  if (jumped(set.weightKg, bests.maxWeightKg)) {
    return `${formatDecimal(set.weightKg)} kg en ${exerciseName} es más de 2,5 veces tu mejor marca (${formatDecimal(
      bests.maxWeightKg ?? 0,
    )} kg). Revisa el peso: si es correcto, súbelo por pasos.`;
  }
  // Seconds of a hold are not reps: the 1RM estimate only applies to rep sets.
  if (timed) return null;
  const e1rm = epley1RM(set.weightKg, set.reps);
  if (jumped(e1rm, bests.maxE1rm)) {
    return `${formatDecimal(set.weightKg)} kg × ${set.reps} en ${exerciseName} supera por mucho tu mejor marca. Revisa el peso y las repeticiones.`;
  }
  if (bests.maxE1rm === null && e1rm > FIRST_LOG_MAX_E1RM_KG) {
    return `${formatDecimal(set.weightKg)} kg × ${set.reps} en ${exerciseName} no parece real. Revisa el peso y las repeticiones.`;
  }
  return null;
}

/** First error among a log's sets (checked against the bests from before the log). */
export function strengthSetsError(
  sets: { weightKg: number; reps: number }[],
  bests: SetBests,
  options: { exerciseName: string; timed?: boolean },
): string | null {
  for (const set of sets) {
    const error = strengthSetError(set, bests, options);
    if (error) return error;
  }
  return null;
}

/** What the athlete already logged on a day (every workout of that date). */
export interface DayStrengthLoad {
  /** Sets saved per exercise id. */
  setsByExercise: Record<string, number>;
  /** Strength XP those sets earned. */
  xp: number;
}

/**
 * Why a log does not fit in its day, or null when it does: no exercise may pass
 * MAX_SETS_PER_EXERCISE_PER_DAY sets and the day may not pass MAX_STRENGTH_XP_PER_DAY.
 * `logXp` is the strength XP of the new sets.
 */
export function dailyStrengthError(
  day: DayStrengthLoad,
  log: { exerciseId: string; exerciseName: string; sets: number }[],
  logXp: number,
): string | null {
  const added = new Map<string, number>();
  for (const entry of log) {
    const total = (added.get(entry.exerciseId) ?? day.setsByExercise[entry.exerciseId] ?? 0) + entry.sets;
    added.set(entry.exerciseId, total);
    if (total > MAX_SETS_PER_EXERCISE_PER_DAY) {
      return `Son más de ${MAX_SETS_PER_EXERCISE_PER_DAY} series de ${entry.exerciseName} en un día, el máximo por ejercicio. Revisa si registraste series de más.`;
    }
  }
  if (day.xp + logXp > MAX_STRENGTH_XP_PER_DAY) {
    return `Con esto superas el máximo de XP de fuerza por día (${formatDecimal(MAX_STRENGTH_XP_PER_DAY)} XP). Revisa los pesos y las repeticiones.`;
  }
  return null;
}

/** True when a cardio log is long enough to earn XP, records and mission progress. */
export function countsAsCardioSession(durationMin: number): boolean {
  return durationMin >= MIN_CARDIO_MINUTES;
}
