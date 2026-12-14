/**
 * "Entrenar juntos" numbers:
 * - The friends ranking ("Amigos" in the "Tabla de posiciones"): the viewer and their friends
 *   by gym visits in the current calendar month (rules in domain/friendsRanking.ts), plus the
 *   lazy monthly "Puesto 1" achievements of the last finished month for the three rankings
 *   (amigos here, sede and global in ./gymRankings.ts). It counts showing up, never how much
 *   anyone lifts. Every query is batched (one per kind of data, whatever the number of
 *   friends) and every count is bounded to the month in SQL.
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
import { rankFriends, type RankingMetric } from "@/domain/friendsRanking";
import {
  earnsMonthlyWin,
  lastFinishedMonth,
  monthlyWinAchievement,
  rankingMonth,
  type GymRankingScope,
  type RankingMonth,
  type RankingScope,
} from "@/domain/gymRankings";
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
import { gymRankingPlace } from "./gymRankings";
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
  /** Visit days in the month, or trained days when `metric` is "workouts". */
  count: number;
  metric: RankingMetric;
}

export interface FriendsRanking {
  /** The calendar month ranked. */
  month: RankingMonth;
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
 * on-time logs, so a closed month cannot be back-filled.
 */
async function rankParticipants(viewerId: string, ids: string[], range: RankingMonth, db: DbExecutor) {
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
 * Friends ranking of the calendar month of `date`. Everyone sharing takes part, zeros
 * included; with fewer than two people the entries are empty. Payloads carry no internal ids.
 */
export async function getFriendsRanking(viewerId: string, date: string = today(), db: DbExecutor = getDb()): Promise<FriendsRanking> {
  const month = rankingMonth(date);
  const ids = await rankingParticipants(viewerId, db);
  if (ids.length < 2) return { month, entries: [] };
  const ranked = await rankParticipants(viewerId, ids, month, db);
  if (ranked.length < 2) return { month, entries: [] };
  return {
    month,
    entries: ranked.map((e) => ({ person: e.person, self: e.self, rank: e.rank, count: e.score, metric: e.metric })),
  };
}

/** The viewer's place in the friends ranking of `month` (null when nobody shares). */
async function friendsRankingPlace(viewerId: string, month: RankingMonth, db: DbExecutor) {
  const ids = await rankingParticipants(viewerId, db);
  if (ids.length < 2) return null;
  const ranked = await rankParticipants(viewerId, ids, month, db);
  const me = ranked.find((e) => e.self);
  return me ? { rank: me.rank, score: me.score, participants: ranked.length } : null;
}

const GYM_SCOPES: readonly GymRankingScope[] = ["sede", "global"];

/**
 * Lazily awards the viewer the monthly "Puesto 1" achievements of the last finished calendar
 * month before `date`, for the friends, sede and global rankings (no cron: called when the
 * viewer opens Juntos). Only the viewer is checked; a tied person gets theirs when they open
 * it. Idempotent: once awarded, a ranking is never computed again for that month. The sede
 * ranking uses the viewer's CURRENT home branch (no branch history is kept).
 */
export async function claimLastMonthRankingWins(viewerId: string, date: string = today(), db: DbExecutor = getDb()): Promise<UnlockedAchievement[]> {
  const month = lastFinishedMonth(date);
  const scopes: RankingScope[] = ["amigos", ...GYM_SCOPES];
  const owned = await Promise.all(scopes.map((scope) => hasAchievement(db, viewerId, monthlyWinAchievement(scope, month.key).code)));
  const pending = scopes.filter((_, i) => !owned[i]);
  if (!pending.length) return [];
  const earned = await Promise.all(
    pending.map(async (scope) => {
      if (scope === "amigos") {
        const place = await friendsRankingPlace(viewerId, month, db);
        return earnsMonthlyWin(scope, place) ? monthlyWinAchievement(scope, month.key) : null;
      }
      const place = await gymRankingPlace(viewerId, scope, month, db);
      return earnsMonthlyWin(scope, place) ? monthlyWinAchievement(scope, month.key, place?.branch ?? null) : null;
    }),
  );
  return awardAchievements(
    db,
    viewerId,
    earned.filter((a) => a !== null),
    null,
  );
}
