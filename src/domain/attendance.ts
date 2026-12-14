/**
 * Gym attendance ("Asistencia"): weekly visit goal and the attendance streak, from the dates
 * the member entered the gym (TNT door check-ins). A different streak from the training one
 * (domain/streak.ts): this one counts WEEKS meeting a visits goal, not routine days.
 * Pure: the caller passes the visit dates, the goal history and today's date.
 *
 * Rules:
 * - Weeks are ISO weeks (Monday to Sunday), keyed by their Monday.
 * - A week's goal is the latest goal whose effective week is on or before it; weeks before
 *   the earliest goal use that earliest goal (and with no goal at all, DEFAULT_WEEKLY_GOAL).
 * - A week "meets" its goal when its distinct visit dates reach the goal.
 * - Streak: consecutive met weeks walking back from the most recent finished week. The current
 *   week adds 1 only once met; until then it is pending and never breaks the streak.
 * - Comodín (joker): at most one missed week per calendar month (the month of the week's
 *   Monday) is protected: it neither breaks nor adds to the streak. A joker only counts when a
 *   met week lies beyond it, so a miss at the old end of the walk never spends one.
 * - The walk stops at the week of the first visit: weeks before it are never misses. There is
 *   no cap on the length: a streak of any number of weeks is counted.
 */
import type { AchievementCandidate } from "./achievements";
import { addDays, isoWeekRange } from "./dates";

export const MIN_WEEKLY_GOAL = 1;
export const MAX_WEEKLY_GOAL = 7;
/** Goal without a routine (and the fallback when there is no goal at all). */
export const DEFAULT_WEEKLY_GOAL = 3;
/** The default goal derived from a routine is at most this many days. */
export const MAX_DEFAULT_WEEKLY_GOAL = 6;
/**
 * Effective week of the first (default) goal: a Monday before any possible visit, so the
 * default goal applies to the whole history and later changes only apply from their week.
 */
export const EARLIEST_GOAL_WEEK = "1970-01-05";

export const ATTENDANCE_STREAK_EXPLANATION = "Semanas seguidas cumpliendo tu meta de visitas al gym";

export interface AttendanceGoal {
  /** Visits per week, 1..7. */
  weeklyGoal: number;
  /** Monday (YYYY-MM-DD) of the first ISO week the goal applies to. */
  effectiveWeek: string;
}

export interface AttendanceInput {
  /** Visit dates (YYYY-MM-DD); duplicates and dates after `today` are ignored. */
  visits: readonly string[];
  goals: readonly AttendanceGoal[];
  today: string;
}

export interface AttendanceSummary {
  totalVisits: number;
  /** Visits in today's calendar month. */
  visitsThisMonth: number;
  /** Visits in the current ISO week. */
  visitsThisWeek: number;
  /** The current week's goal. */
  weeklyGoal: number;
  currentWeekMet: boolean;
  /** Consecutive weeks meeting the goal (see the module rules). */
  streakWeeks: number;
  /** Longest streak in the whole history (never less than `streakWeeks`). */
  bestStreakWeeks: number;
  /** Missed weeks the current streak survived thanks to a joker. */
  jokersUsed: number;
  /**
   * Whether the joker of the current week's month (its Monday's month) is still unused by the
   * current streak, i.e. a miss this week would not break it.
   */
  jokerAvailable: boolean;
  firstVisit: string | null;
  lastVisit: string | null;
}

/** A goal clamped to 1..7 (whole days). */
export function clampWeeklyGoal(goal: number): number {
  if (!Number.isFinite(goal)) return DEFAULT_WEEKLY_GOAL;
  return Math.min(MAX_WEEKLY_GOAL, Math.max(MIN_WEEKLY_GOAL, Math.round(goal)));
}

/** Whether `value` is a valid weekly goal (a whole number 1..7). */
export function isValidWeeklyGoal(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN_WEEKLY_GOAL && value <= MAX_WEEKLY_GOAL;
}

/** First goal of a member: the active routine's training days (1..6), or 3 without a routine. */
export function defaultWeeklyGoal(routineDays: number | null): number {
  if (!routineDays || routineDays < 1) return DEFAULT_WEEKLY_GOAL;
  return Math.min(MAX_DEFAULT_WEEKLY_GOAL, Math.max(MIN_WEEKLY_GOAL, Math.round(routineDays)));
}

/** Monday (YYYY-MM-DD) of the ISO week containing `date`. */
export const weekOf = (date: string): string => isoWeekRange(date).start;

/** A week's goal from the goal history (see the module rules). */
export function goalForWeek(goals: readonly AttendanceGoal[], week: string): number {
  if (goals.length === 0) return DEFAULT_WEEKLY_GOAL;
  const sorted = [...goals].sort((a, b) => (a.effectiveWeek < b.effectiveWeek ? -1 : a.effectiveWeek > b.effectiveWeek ? 1 : 0));
  let goal = sorted[0]!.weeklyGoal;
  for (const g of sorted) {
    if (g.effectiveWeek > week) break;
    goal = g.weeklyGoal;
  }
  return clampWeeklyGoal(goal);
}

interface Weeks {
  /** Visits per week Monday. */
  count: Map<string, number>;
  goal: (week: string) => number;
  met: (week: string) => boolean;
  /** Monday of the first visit's week (null without visits). */
  floor: string | null;
}

/**
 * Walks back from `from` (a Monday) to the floor: met weeks add 1, a miss spends its month's
 * joker or ends the walk. Jokers spent after the last met week found are given back.
 */
function walkBack(weeks: Weeks, from: string): { met: number; jokerMonths: string[] } {
  let met = 0;
  const committed: string[] = [];
  let pending: string[] = [];
  const spent = new Set<string>();
  if (!weeks.floor) return { met, jokerMonths: committed };
  for (let week = from; week >= weeks.floor; week = addDays(week, -7)) {
    if (weeks.met(week)) {
      met += 1;
      committed.push(...pending);
      pending = [];
      continue;
    }
    const month = week.slice(0, 7);
    if (spent.has(month)) break;
    spent.add(month);
    pending.push(month);
  }
  return { met, jokerMonths: committed };
}

export function computeAttendance(input: AttendanceInput): AttendanceSummary {
  const today = input.today;
  const visits = [...new Set(input.visits.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today))].sort();
  const currentWeek = weekOf(today);
  const month = today.slice(0, 7);

  const count = new Map<string, number>();
  for (const d of visits) {
    const w = weekOf(d);
    count.set(w, (count.get(w) ?? 0) + 1);
  }
  const goalCache = new Map<string, number>();
  const goal = (week: string) => {
    let g = goalCache.get(week);
    if (g === undefined) {
      g = goalForWeek(input.goals, week);
      goalCache.set(week, g);
    }
    return g;
  };
  const weeks: Weeks = {
    count,
    goal,
    met: (week) => (count.get(week) ?? 0) >= goal(week),
    floor: visits.length ? weekOf(visits[0]!) : null,
  };

  const currentWeekMet = weeks.met(currentWeek);
  const lastFinished = addDays(currentWeek, -7);
  const past = walkBack(weeks, lastFinished);
  const streakWeeks = (currentWeekMet ? 1 : 0) + past.met;
  const jokerMonths = past.jokerMonths;

  // Best: the streak ending at each met finished week (each walk stops at its first break).
  // Only where a run of met weeks ends: from a met week whose next week is also met, the walk
  // is exactly one shorter than that next week's, so skipping it keeps this linear for long runs.
  let best = streakWeeks;
  if (weeks.floor) {
    for (let week = lastFinished; week >= weeks.floor; week = addDays(week, -7)) {
      if (!weeks.met(week)) continue;
      if (week !== lastFinished && weeks.met(addDays(week, 7))) continue;
      const run = walkBack(weeks, week).met;
      if (run > best) best = run;
    }
  }

  return {
    totalVisits: visits.length,
    visitsThisMonth: visits.filter((d) => d.startsWith(month)).length,
    visitsThisWeek: count.get(currentWeek) ?? 0,
    weeklyGoal: goal(currentWeek),
    currentWeekMet,
    streakWeeks,
    bestStreakWeeks: best,
    jokersUsed: jokerMonths.length,
    jokerAvailable: !jokerMonths.includes(currentWeek.slice(0, 7)),
    firstVisit: visits[0] ?? null,
    lastVisit: visits.at(-1) ?? null,
  };
}

/** "1 semana" / "5 semanas". */
export const weeksLabel = (n: number) => `${n} ${n === 1 ? "semana" : "semanas"}`;

export const VISIT_MILESTONES = [10, 25, 50, 100, 250, 500] as const;
export const ATTENDANCE_STREAK_MILESTONES = [4, 8, 12, 26, 52] as const;
/** XP for each distinct visit date (added to the player's XP, never stored as achievements). */
export const XP_PER_VISIT = 10;

/** Player XP earned by `visits` distinct visit dates. */
export const visitXp = (visits: number): number => Math.max(0, Math.trunc(visits)) * XP_PER_VISIT;

const VISIT_MILESTONE_XP: Record<(typeof VISIT_MILESTONES)[number], number> = { 10: 50, 25: 100, 50: 150, 100: 250, 250: 400, 500: 600 };

/**
 * Attendance achievements reached (idempotent by code): total visits milestones and the best
 * attendance streak's milestones, so weeks imported from TNT history count too.
 */
export function attendanceAchievements(summary: Pick<AttendanceSummary, "totalVisits" | "bestStreakWeeks" | "streakWeeks">): AchievementCandidate[] {
  const visits = VISIT_MILESTONES.filter((n) => summary.totalVisits >= n).map((n) => ({
    code: `visits:${n}`,
    title: `${n} visitas`,
    description: `Fuiste ${n} veces al gym.`,
    xp: VISIT_MILESTONE_XP[n],
    exerciseId: null,
  }));
  const weeks = Math.max(summary.bestStreakWeeks, summary.streakWeeks);
  const streak = ATTENDANCE_STREAK_MILESTONES.filter((n) => weeks >= n).map((n) => ({
    code: `attendance_streak:${n}`,
    title: `Asistencia: ${n} semanas`,
    description: `${n} semanas seguidas cumpliendo tu meta de visitas al gym.`,
    xp: n * 10,
    exerciseId: null,
  }));
  return [...visits, ...streak];
}
