/**
 * Training streak ("racha"): consecutive scheduled training days completed.
 * Pure: the caller supplies the routine's weekdays and the dates with a workout.
 */
import type { AchievementCandidate } from "./achievements";
import { addDays, isoDayOfWeek } from "./dates";

export interface StreakInput {
  /** ISO weekdays of the active routine (1 = Monday … 7 = Sunday). */
  scheduledDays: readonly number[];
  /** Dates (YYYY-MM-DD) with at least one logged workout. */
  trainedDates: readonly string[];
  today: string;
  /** Date the active routine was created: earlier days are outside the streak. */
  routineStartedOn: string;
}

/** Safety bound for the backwards walk (about two years). */
const MAX_DAYS = 800;

/**
 * Walks back from today:
 * - rest days (not scheduled) are skipped: they never break the streak;
 * - today, when scheduled and not trained yet, is still pending (skipped);
 * - a scheduled day with a workout adds 1; a scheduled day without one ends the streak;
 * - the walk stops at the routine's start date (days before it never break it).
 */
export function trainingStreak(input: StreakInput): number {
  const scheduled = new Set(input.scheduledDays);
  if (scheduled.size === 0) return 0;
  const trained = new Set(input.trainedDates);
  let streak = 0;
  let date = input.today;
  for (let i = 0; i < MAX_DAYS && date >= input.routineStartedOn; i++, date = addDays(date, -1)) {
    if (!scheduled.has(isoDayOfWeek(date))) continue;
    if (trained.has(date)) streak += 1;
    else if (date !== input.today) break;
  }
  return streak;
}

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
