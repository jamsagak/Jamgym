/**
 * Training streak ("racha"): consecutive scheduled training days completed.
 * Pure: the caller supplies the routines' weekdays and the dates with a workout.
 */
import type { AchievementCandidate } from "./achievements";
import { addDays, isoDayOfWeek, isoWeekRange } from "./dates";

/** A routine that was active before the current one, from `from` until the day before `until`. */
export interface PastSchedule {
  /** ISO weekdays it scheduled (1 = Monday … 7 = Sunday). */
  days: readonly number[];
  from: string;
  /** Day another routine took over (exclusive). */
  until: string;
}

export interface StreakInput {
  /** ISO weekdays of the active routine (1 = Monday … 7 = Sunday). */
  scheduledDays: readonly number[];
  /** Dates (YYYY-MM-DD) with at least one logged workout. */
  trainedDates: readonly string[];
  today: string;
  /** Date the active routine became active: earlier days follow `previous`, if known. */
  routineStartedOn: string;
  /**
   * Routines active before the current one. Their own weekdays apply on their dates, so
   * switching routines never resets the streak. Days no routine covers end the walk.
   */
  previous?: readonly PastSchedule[];
}

/**
 * Walks back from today:
 * - rest days (not scheduled) are skipped: they never break the streak;
 * - today, when scheduled and not trained yet, is still pending (skipped);
 * - a scheduled day with a workout adds 1;
 * - a scheduled day without one is a moved session, not a miss, when the athlete trained on
 *   an unscheduled day of the same week (each such day covers one missed day and adds 1);
 *   otherwise it ends the streak;
 * - each date follows the routine active on it; the walk stops where no routine is known.
 * The walk is bounded by the data, not by a fixed number of days: before the week of the
 * earliest trained date nothing can count, so a continuous streak of any length is counted.
 */
export function trainingStreak(input: StreakInput): number {
  const current = new Set(input.scheduledDays);
  if (current.size === 0) return 0;
  const past = [...(input.previous ?? [])]
    .filter((p) => p.from < p.until)
    .sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : 0))
    .map((p) => ({ ...p, set: new Set(p.days) }));
  const scheduleOn = (date: string): Set<number> | null => {
    if (date >= input.routineStartedOn) return current;
    return past.find((p) => p.from <= date && date < p.until)?.set ?? null;
  };
  const trained = new Set(input.trainedDates);
  if (trained.size === 0) return 0;
  // Before this Monday no day is trained and no week has a spare session: the streak cannot reach it.
  const floor = isoWeekRange(input.trainedDates.reduce((min, d) => (d < min ? d : min))).start;

  // Unscheduled training days of each ISO week (up to today): the sessions moved off their day.
  const spare = new Map<string, number>();
  const spareIn = (weekStart: string): number => {
    const known = spare.get(weekStart);
    if (known !== undefined) return known;
    let n = 0;
    for (let d = weekStart, i = 0; i < 7 && d <= input.today; i++, d = addDays(d, 1)) {
      const days = scheduleOn(d);
      if (days && trained.has(d) && !days.has(isoDayOfWeek(d))) n += 1;
    }
    spare.set(weekStart, n);
    return n;
  };

  let streak = 0;
  for (let date = input.today; date >= floor; date = addDays(date, -1)) {
    const days = scheduleOn(date);
    if (!days) break;
    if (!days.has(isoDayOfWeek(date))) continue;
    if (trained.has(date)) {
      streak += 1;
      continue;
    }
    if (date === input.today) continue;
    const week = isoWeekRange(date).start;
    const left = spareIn(week);
    if (left === 0) break;
    spare.set(week, left - 1);
    streak += 1;
  }
  return streak;
}

/**
 * The streak's unit everywhere it is shown (GAM-12): it counts scheduled trainings done in a
 * row, not calendar days ("5 días" read as five days in a row).
 */
export const streakUnit = (n: number) => (n === 1 ? "entrenamiento" : "entrenamientos");
export const STREAK_EXPLANATION = "Entrenamientos seguidos sin saltarte ningún día de tu rutina";

export const STREAK_MILESTONES = [3, 7, 14, 30] as const;

/** One achievement per milestone reached (idempotent by code, like the workout milestones). */
export function streakAchievements(streak: number): AchievementCandidate[] {
  return STREAK_MILESTONES.filter((n) => streak >= n).map((n) => ({
    code: `streak:${n}`,
    title: `Racha de ${n}`,
    description: `${n} entrenamientos seguidos sin saltarte ningún día de tu rutina.`,
    xp: n * 10,
    exerciseId: null,
  }));
}
