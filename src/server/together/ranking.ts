/**
 * "Entrenar juntos" numbers:
 * - The friends ranking ("Tabla de posición"): the viewer and their friends by gym visits in
 *   the current week or month (rules in domain/friendsRanking.ts), plus the lazy
 *   "Puesto 1 de la semana" achievement for the last finished week. It counts showing up,
 *   never how much anyone lifts. Every query is batched (one per kind of data, whatever the
 *   number of friends) and every count is bounded to the period in SQL.
 * - "Tu semana": the viewer's own plan adherence (sessions done versus planned in the active
 *   routine; self only, no rank).
 *
 * Known gaps of "Tu semana" (accepted for v1):
 * - `planned` comes from the routine's scheduled weekdays (like the training streak), while
 *   the `train_days` mission still uses the athlete profile's `daysPerWeek`.
 * - A routine switched mid-week starts counting on the day it became active, so that week's
 *   earlier sessions drop out of `done`.
 */
import { getDb, type DbExecutor } from "@/db/client";
import type { RoutineRow } from "@/db/schema";
import { isoWeekRange } from "@/domain/dates";
import {
  earnsWeeklyWin,
  lastFinishedWeek,
  rankFriends,
  rankingPeriodRange,
  weeklyWinAchievement,
  type RankingMetric,
  type RankingPeriod,
  type RankingRange,
} from "@/domain/friendsRanking";
import { decideProfileAccess } from "@/domain/privacy";
import { planStartDate } from "@/domain/routineWeek";
import { planAdherence } from "@/domain/together";
import { getVisitDaysForUsers } from "../attendance/service";
import { today } from "../clock";
import { awardAchievements, hasAchievement, type UnlockedAchievement } from "../gamification/service";
import { getActiveRoutineRow, routineStartedOn } from "../routines/repository";
import { listFriendIds } from "../social/access";
import { getPrivacySettingsMap } from "../social/privacy";
import { countTrainedDaysForUsers, getTrainedDatesForUsers } from "../workouts/repository";
import { getPublicPeople, type PublicPerson } from "./people";

export interface WeekProgress {
  planned: number;
  done: number;
  /**
   * The routine's first training day when it is still ahead (the routine started after this
   * week's training days): the week shows "Tu plan empieza el lunes" instead of "0/0".
   */
  startsOn: string | null;
}

/** Adherence of one routine in the ISO week `[start, end]`, counting only on-time logs. */
function adherenceOf(routine: RoutineRow, trainedDates: readonly string[], week: { start: string; end: string }) {
  return planAdherence({
    scheduledDays: routine.days.map((d) => d.dayOfWeek),
    trainedDates,
    weekStart: week.start,
    weekEnd: week.end,
    routineStartedOn: routineStartedOn(routine),
  });
}

/**
 * The user's own progress in the ISO week of `weekOf` (self only, no rank). Only on-time logs
 * count (no back-filling a closed week), and days before the routine started never count.
 * Null without an active routine.
 */
export async function getMyWeekProgress(userId: string, weekOf: string = today(), db: DbExecutor = getDb()): Promise<WeekProgress | null> {
  const week = isoWeekRange(weekOf);
  const [routine, dates] = await Promise.all([
    getActiveRoutineRow(db, userId),
    getTrainedDatesForUsers(db, [userId], week.start, week.end, { onTimeOnly: true }),
  ]);
  if (!routine) return null;
  const { planned, done } = adherenceOf(routine, dates.get(userId) ?? [], week);
  const startsOn = planStartDate({
    scheduledDays: routine.days.map((d) => d.dayOfWeek),
    routineStartedOn: routineStartedOn(routine),
    today: weekOf,
  });
  return { planned, done, startsOn };
}

export interface RankingEntry {
  person: PublicPerson;
  /** The viewer's own row. */
  self: boolean;
  /** Competition ranking (1, 2, 2, 4). */
  rank: number;
  /** Visit days in the period, or trained days when `metric` is "workouts". */
  count: number;
  metric: RankingMetric;
}

export interface FriendsRanking {
  period: RankingPeriod;
  /** First and last date of the period. */
  start: string;
  end: string;
  /** Empty when fewer than two people take part (the UI invites friends instead). */
  entries: RankingEntry[];
}

/**
 * The viewer plus the friends whose access includes both workouts and routine (activity
 * "nobody" turns both off): the same rule as the earlier plan-adherence ranking. Blocked
 * people are never friends (listFriendIds). Empty when nobody shares, so callers skip the
 * counts.
 */
async function rankingParticipants(viewerId: string, db: DbExecutor): Promise<string[]> {
  const friendIds = await listFriendIds(viewerId, db);
  if (!friendIds.length) return [];
  const settings = await getPrivacySettingsMap(friendIds, db);
  const sharing = friendIds.filter((id) => {
    const access = decideProfileAccess("friends", settings.get(id)!);
    return access.workouts && access.routine;
  });
  return sharing.length ? [viewerId, ...sharing] : [];
}

/**
 * Ranks `ids` in `range`: visit days (or trained days without a visits source) and trained
 * days for the tie-break, three batched queries plus the people cards. Trained days count only
 * on-time logs, so a closed week cannot be back-filled.
 */
async function rankParticipants(viewerId: string, ids: string[], range: RankingRange, db: DbExecutor) {
  const [visits, trained, people] = await Promise.all([
    getVisitDaysForUsers(ids, range, db),
    countTrainedDaysForUsers(db, ids, range.start, range.end, { onTimeOnly: true }),
    getPublicPeople(db, ids),
  ]);
  const candidates = ids.flatMap((id) => {
    const person = people.get(id);
    if (!person) return [];
    // The key only orders rows inside a tie (alphabetical by username); the id keeps it unique.
    return [{ key: `${person.username}\u0000${id}`, person, self: id === viewerId, visitDays: visits.get(id) ?? null, trainedDays: trained.get(id) ?? 0 }];
  });
  return rankFriends(candidates);
}

/**
 * Friends ranking of the current `period` ("semana": the ISO week of `date`, "mes": its
 * calendar month). Everyone sharing takes part, zeros included; with fewer than two people
 * the entries are empty. Payloads carry no internal ids.
 */
export async function getFriendsRanking(
  viewerId: string,
  period: RankingPeriod = "semana",
  date: string = today(),
  db: DbExecutor = getDb(),
): Promise<FriendsRanking> {
  const range = rankingPeriodRange(period, date);
  const base = { period, start: range.start, end: range.end };
  const ids = await rankingParticipants(viewerId, db);
  if (ids.length < 2) return { ...base, entries: [] };
  const ranked = await rankParticipants(viewerId, ids, range, db);
  if (ranked.length < 2) return { ...base, entries: [] };
  return {
    ...base,
    entries: ranked.map((e) => ({ person: e.person, self: e.self, rank: e.rank, count: e.score, metric: e.metric })),
  };
}

/**
 * Lazily awards the viewer "Puesto 1 de la semana" for the last finished ISO week before
 * `date` (no cron: called when the viewer opens the ranking). Only the viewer is checked; a
 * tied friend gets theirs when they open it. Idempotent: one lookup once it was awarded.
 */
export async function claimLastWeekRankingWin(viewerId: string, date: string = today(), db: DbExecutor = getDb()): Promise<UnlockedAchievement[]> {
  const week = lastFinishedWeek(date);
  const achievement = weeklyWinAchievement(week.key);
  if (await hasAchievement(db, viewerId, achievement.code)) return [];
  const ids = await rankingParticipants(viewerId, db);
  if (ids.length < 2) return [];
  const ranked = await rankParticipants(viewerId, ids, week, db);
  if (!earnsWeeklyWin(ranked)) return [];
  return awardAchievements(db, viewerId, [achievement], null);
}
