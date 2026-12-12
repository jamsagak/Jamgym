/**
 * "Entrenar juntos" (train together): pure rules for session invites, duo bonuses,
 * plan-adherence ranking and consistency challenges. No DB, no clock: the server
 * layer (src/server/together) passes `today` / `nowTime` from src/server/clock.ts.
 *
 * Dates are plain `YYYY-MM-DD` strings and times are local wall-clock `HH:MM`.
 */
import type { AchievementCandidate } from "./achievements";
import { addDays, isoDayOfWeek, isoWeekKey, isoWeekRange } from "./dates";

/** How far ahead (in days) a session can be scheduled. */
export const INVITE_HORIZON_DAYS = 14;
export const INVITE_NOTE_MAX = 140;
/** XP of the `duo:<date>` achievement. */
export const DUO_XP = 30;
/** Duo bonuses per user and ISO week. */
export const DUO_WEEKLY_CAP = 3;
/** Lifetime duo counts that unlock a `duos:<n>` milestone. */
export const DUO_MILESTONES = [1, 5, 10, 25] as const;
/** XP of each milestone, aligned with DUO_MILESTONES. */
export const DUO_MILESTONE_XP = [20, 40, 60, 100] as const;
/** A log counts for date D if it was made before the end of D + LATE_LOG_GRACE_DAYS. */
export const LATE_LOG_GRACE_DAYS = 1;
export const CHALLENGE_WEEK_OPTIONS = [2, 4] as const;
export const CHALLENGE_XP_PER_WEEK = 10;
export const PENDING_CHALLENGE_TTL_DAYS = 7;
export const TRAIN_TOGETHER_MISSION_XP = 30;

/**
 * Codes earned by training with friends: `duo:<date>`, `duos:<n>`, `challenge:<id>` and
 * the `mission:<week>:train_together` mission.
 */
export function isTogetherAchievementCode(code: string): boolean {
  if (code.startsWith("duo:") || code.startsWith("duos:") || code.startsWith("challenge:")) return true;
  return code.startsWith("mission:") && code.endsWith(":train_together");
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A real calendar date in `YYYY-MM-DD` form (rejects 2026-02-30). */
function isValidDate(date: string): boolean {
  return DATE_RE.test(date) && addDays(date, 0) === date;
}

export type InviteScheduleCheck = { ok: true } | { ok: false; reason: "format" | "past" | "too_far" };

/**
 * Whether a session at `date` `time` can be proposed now. `today` / `nowTime` come from the
 * server clock (app time zone); the client never decides what is past.
 */
export function validateInviteSchedule(input: { date: string; time: string; today: string; nowTime: string }): InviteScheduleCheck {
  const { date, time, today, nowTime } = input;
  if (!isValidDate(date) || !TIME_RE.test(time)) return { ok: false, reason: "format" };
  if (date < today || (date === today && time <= nowTime)) return { ok: false, reason: "past" };
  if (date > addDays(today, INVITE_HORIZON_DAYS)) return { ok: false, reason: "too_far" };
  return { ok: true };
}

export type StoredInviteStatus = "pending" | "accepted" | "declined" | "cancelled";
export type InviteState = StoredInviteStatus | "expired" | "past";

/** Display state: a pending invite whose day went by expired; an accepted one is past. */
export function inviteState(invite: { status: StoredInviteStatus; sessionDate: string }, today: string): InviteState {
  if (invite.sessionDate < today) {
    if (invite.status === "pending") return "expired";
    if (invite.status === "accepted") return "past";
  }
  return invite.status;
}

/** ISO weekdays (1 = Monday … 7 = Sunday) both people train: sorted and de-duplicated. */
export function commonTrainingDays(a: readonly number[], b: readonly number[]): number[] {
  const other = new Set(b);
  return [...new Set(a)].filter((d) => other.has(d)).sort((x, y) => x - y);
}

/**
 * The next `count` dates from `today` (included) up to `today + horizon` whose ISO weekday
 * is in `days`.
 */
export function upcomingDatesForWeekdays(
  days: readonly number[],
  today: string,
  horizon: number = INVITE_HORIZON_DAYS,
  count = 3,
): string[] {
  const wanted = new Set(days);
  const result: string[] = [];
  if (wanted.size === 0 || count <= 0) return result;
  for (let offset = 0; offset <= horizon && result.length < count; offset++) {
    const date = addDays(today, offset);
    if (wanted.has(isoDayOfWeek(date))) result.push(date);
  }
  return result;
}

/**
 * Duo bonus for training on `date` together with a friend, as agreed. The caller guarantees
 * that `duo:<date>` does not exist yet for this user and that both counts exclude it.
 * Reaching the weekly cap returns nothing (no bonus and no milestone). Titles never name
 * the partner.
 */
export function duoAchievements(input: { date: string; weekDuoCount: number; lifetimeDuoCount: number }): AchievementCandidate[] {
  if (input.weekDuoCount >= DUO_WEEKLY_CAP) return [];
  const result: AchievementCandidate[] = [
    {
      code: `duo:${input.date}`,
      title: "Entreno en dúo",
      description: "Entrenaste el mismo día que un amigo, como lo acordaron.",
      xp: DUO_XP,
      exerciseId: null,
    },
  ];
  const n = input.lifetimeDuoCount + 1;
  const index = (DUO_MILESTONES as readonly number[]).indexOf(n);
  if (index >= 0) {
    result.push({
      code: `duos:${n}`,
      title: n === 1 ? "Primer dúo" : `Dúo x${n}`,
      description: n === 1 ? "Entrenaste en dúo con un amigo por primera vez." : `${n} entrenos en dúo con amigos.`,
      xp: DUO_MILESTONE_XP[index]!,
      exerciseId: null,
    });
  }
  return result;
}

export interface Adherence {
  planned: number;
  done: number;
  ratio: number;
}

/**
 * Sessions done versus planned in `[max(weekStart, routineStartedOn), weekEnd]`.
 * `planned` counts the routine's scheduled weekdays in that range; `done` counts distinct
 * trained dates in the range (any weekday: Tuesday instead of Monday counts), capped at
 * `planned`.
 */
export function planAdherence(input: {
  scheduledDays: readonly number[];
  trainedDates: readonly string[];
  weekStart: string;
  weekEnd: string;
  routineStartedOn: string;
}): Adherence {
  const from = input.routineStartedOn > input.weekStart ? input.routineStartedOn : input.weekStart;
  const scheduled = new Set(input.scheduledDays);
  let planned = 0;
  for (let date = from; date <= input.weekEnd; date = addDays(date, 1)) {
    if (scheduled.has(isoDayOfWeek(date))) planned++;
  }
  const trained = new Set(input.trainedDates.filter((d) => d >= from && d <= input.weekEnd)).size;
  const done = Math.min(planned, trained);
  return { planned, done, ratio: planned ? done / planned : 0 };
}

export type RankedAdherence<T> = T & { ratio: number; rank: number };

/**
 * Ranking of plan adherence. Entries with `planned = 0` or `done = 0` are REMOVED: nobody
 * is listed with "0%". Order: ratio desc, done desc, key asc. Competition ranking
 * (1, 1, 3): entries with the same ratio and the same `done` share a rank.
 */
export function rankAdherence<T extends { key: string; planned: number; done: number }>(entries: readonly T[]): RankedAdherence<T>[] {
  // Ratios are compared by cross-multiplication to avoid floating-point ties.
  const compareRatio = (a: T, b: T) => b.done * a.planned - a.done * b.planned;
  const sorted = entries
    .filter((e) => e.planned > 0 && e.done > 0)
    .sort((a, b) => compareRatio(a, b) || b.done - a.done || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const result: RankedAdherence<T>[] = [];
  sorted.forEach((entry, i) => {
    const prev = sorted[i - 1];
    const tied = prev !== undefined && compareRatio(prev, entry) === 0 && prev.done === entry.done;
    result.push({ ...entry, ratio: entry.done / entry.planned, rank: tied ? result[i - 1]!.rank : i + 1 });
  });
  return result;
}

export type ChallengeWeekState = "hit" | "missed" | "current" | "upcoming";

export interface ChallengeWeek {
  weekKey: string;
  start: string;
  end: string;
  done: number;
  target: number;
  state: ChallengeWeekState;
}

export interface ChallengeProgress {
  weeks: ChallengeWeek[];
  /** Every week hit. */
  completed: boolean;
  /** Some week ended below target. */
  failed: boolean;
  finished: boolean;
}

/**
 * Progress of one person in a consistency challenge: each week needs `target` distinct
 * trained dates. A week is `hit` as soon as the target is reached (current week included)
 * and `missed` once it ended below target.
 */
export function challengeProgress(input: {
  startWeek: string;
  weeks: number;
  target: number;
  trainedDates: readonly string[];
  today: string;
}): ChallengeProgress {
  const trained = [...new Set(input.trainedDates)];
  const weeks: ChallengeWeek[] = [];
  for (let i = 0; i < input.weeks; i++) {
    const start = addDays(input.startWeek, 7 * i);
    const end = addDays(start, 6);
    const done = Math.min(input.target, trained.filter((d) => d >= start && d <= end).length);
    const state: ChallengeWeekState =
      done >= input.target ? "hit" : input.today > end ? "missed" : input.today >= start ? "current" : "upcoming";
    weeks.push({ weekKey: isoWeekKey(start), start, end, done, target: input.target, state });
  }
  const completed = weeks.length > 0 && weeks.every((w) => w.state === "hit");
  const failed = weeks.some((w) => w.state === "missed");
  const last = weeks.at(-1);
  const finished = completed || failed || (last !== undefined && input.today > last.end);
  return { weeks, completed, failed, finished };
}

/** Achievement for completing a challenge (individual: no winner or loser). */
export function challengeAchievement(id: string, weeks: number): AchievementCandidate {
  return {
    code: `challenge:${id}`,
    title: "Reto cumplido",
    description: `${weeks} semanas cumpliendo tu plan.`,
    xp: weeks * CHALLENGE_XP_PER_WEEK,
    exerciseId: null,
  };
}

/** Monday of the ISO week after the one containing `date`. */
export function nextMonday(date: string): string {
  return addDays(isoWeekRange(date).start, 7);
}
