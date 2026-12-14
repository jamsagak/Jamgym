/**
 * "Entrenar juntos" numbers:
 * - The friends ranking ("Amigos" in the "Tabla de posiciones"): the viewer and their friends
 *   by gym visits in the current calendar month (rules in domain/friendsRanking.ts), plus the
 *   lazy monthly "Puesto 1" achievements of the last finished month for the three rankings
 *   (amigos here, sede and global in ./gymRankings.ts). It counts showing up, never how much
 *   anyone lifts. Every query is batched (one per kind of data, whatever the number of
 *   friends) and every count is bounded to the month in SQL. Only the first
 *   FRIENDS_RANKING_TOP rows and the viewer's row are sent to the page, however many friends.
 * - "Tu semana": the viewer's own plan adherence (sessions done versus planned in the active
 *   routine; self only, no rank).
 *
 * Known gaps of "Tu semana" (accepted for v1):
 * - `planned` comes from the routine's scheduled weekdays (like the training streak), while
 *   the `train_days` mission still uses the athlete profile's `daysPerWeek`.
 * - A routine switched mid-week starts counting on the day it became active, so that week's
 *   earlier sessions drop out of `done`.
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { trainerProfiles, userPrivacy, users, type RoutineRow } from "@/db/schema";
import { isoWeekRange } from "@/domain/dates";
import { FRIENDS_RANKING_TOP, rankFriends, rankingParticipantIds, type RankingMetric } from "@/domain/friendsRanking";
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
import { hasTrainerRole } from "../trainer/profiles";
import { listFriendIds } from "../social/access";
import { privacySettingsFromRow } from "../social/privacy";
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
  /** Everyone ranked; 0 when fewer than two people take part (the UI invites friends instead). */
  total: number;
  /** The first FRIENDS_RANKING_TOP rows (ties may hold more than three ranks of 1); empty below two people. */
  entries: RankingEntry[];
  /** The viewer's own row, even far below the top (null when the ranking is empty or the viewer is a trainer). */
  viewer: RankingEntry | null;
  /** The viewer holds an active trainer role: they see their friends ranked but never take part. */
  viewerIsTrainer: boolean;
}

/**
 * Who takes part (domain rankingParticipantIds): the viewer plus the friends whose access
 * includes both workouts and routine (activity "nobody" turns both off), the same rule as the
 * earlier plan-adherence ranking, minus trainers (an active trainer_profiles row: trainers never
 * take part in rankings, owner rule). A trainer viewer sees their friends ranked without a row
 * of their own. Blocked people are never friends (listFriendIds). Privacy and the trainer role
 * of every friend come from ONE query; the viewer's own role is the per-request memoised
 * hasTrainerRole (TabTopBar already read it on page renders). `ids` is empty when fewer than two
 * take part, so callers skip the counts.
 */
async function rankingParticipants(viewerId: string, db: DbExecutor): Promise<{ ids: string[]; viewerIsTrainer: boolean }> {
  const [friendIds, viewerIsTrainer] = await Promise.all([listFriendIds(viewerId, db), hasTrainerRole(db, viewerId)]);
  if (!friendIds.length) return { ids: [], viewerIsTrainer };
  const rows = await db
    .select({ id: users.id, privacy: userPrivacy, trainer: sql<boolean>`${trainerProfiles.userId} is not null` })
    .from(users)
    .leftJoin(userPrivacy, eq(userPrivacy.userId, users.id))
    .leftJoin(trainerProfiles, and(eq(trainerProfiles.userId, users.id), isNull(trainerProfiles.revokedAt)))
    .where(inArray(users.id, friendIds));
  const friends = rows.map((r) => {
    const access = decideProfileAccess("friends", privacySettingsFromRow(r.privacy ?? undefined));
    return { id: r.id, sharing: access.workouts && access.routine, trainer: r.trainer === true };
  });
  return { ids: rankingParticipantIds(viewerId, viewerIsTrainer, friends), viewerIsTrainer };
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
 * included; with fewer than two people the entries are empty. Only the first
 * FRIENDS_RANKING_TOP rows and the viewer's row are returned. Payloads carry no internal ids.
 */
export async function getFriendsRanking(viewerId: string, date: string = today(), db: DbExecutor = getDb()): Promise<FriendsRanking> {
  const month = rankingMonth(date);
  const { ids, viewerIsTrainer } = await rankingParticipants(viewerId, db);
  const empty: FriendsRanking = { month, total: 0, entries: [], viewer: null, viewerIsTrainer };
  if (ids.length < 2) return empty;
  const ranked = await rankParticipants(viewerId, ids, month, db);
  if (ranked.length < 2) return empty;
  const toEntry = (e: (typeof ranked)[number]): RankingEntry => ({ person: e.person, self: e.self, rank: e.rank, count: e.score, metric: e.metric });
  const mine = ranked.find((e) => e.self);
  return {
    month,
    total: ranked.length,
    entries: ranked.slice(0, FRIENDS_RANKING_TOP).map(toEntry),
    viewer: mine ? toEntry(mine) : null,
    viewerIsTrainer,
  };
}

/** The viewer's place in the friends ranking of `month` (null when nobody shares or the viewer is a trainer). */
async function friendsRankingPlace(viewerId: string, month: RankingMonth, db: DbExecutor) {
  const { ids, viewerIsTrainer } = await rankingParticipants(viewerId, db);
  if (viewerIsTrainer || ids.length < 2) return null;
  const ranked = await rankParticipants(viewerId, ids, month, db);
  const me = ranked.find((e) => e.self);
  return me ? { rank: me.rank, score: me.score, participants: ranked.length } : null;
}

const GYM_SCOPES: readonly GymRankingScope[] = ["sede", "global"];

/**
 * Marks `month` as checked for the viewer (users.ranking_checked_month) unless it already was:
 * true only for the first caller, so the rankings of a month are computed once per person (a
 * conditional UPDATE, safe when two page loads race).
 */
async function claimMonthCheck(db: DbExecutor, viewerId: string, monthKey: string): Promise<boolean> {
  const claimed = await db
    .update(users)
    .set({ rankingCheckedMonth: monthKey })
    .where(and(eq(users.id, viewerId), sql`${users.rankingCheckedMonth} is distinct from ${monthKey}`))
    .returning({ id: users.id });
  return claimed.length > 0;
}

/**
 * Lazily awards the viewer the monthly "Puesto 1" achievements of the last finished calendar
 * month before `date`, for the friends, sede and global rankings (no cron: called when the
 * viewer opens Juntos). Only the viewer is checked; a tied person gets theirs when they open
 * it. Trainers never win: they take part in no ranking, so the best member who is not a
 * trainer is the #1. Each month is checked ONCE per person (users.ranking_checked_month): later loads cost one
 * UPDATE that changes nothing. Best effort: visits TNT syncs after that check (someone who had
 * not opened the app since the month ended) do not reopen it; a check that fails is released so
 * the next load retries. The sede ranking uses the viewer's CURRENT home branch (no branch
 * history is kept).
 */
/**
 * Day of the month from which last month's wins are judged (owner decision): members' visits
 * only sync when they open the app, so the first two days leave time for late syncs to land.
 */
export const MONTHLY_WIN_CHECK_DAY = 3;

export async function claimLastMonthRankingWins(viewerId: string, date: string = today(), db: DbExecutor = getDb()): Promise<UnlockedAchievement[]> {
  // Too early in the month: nothing is judged or recorded yet, so a later visit still checks.
  if (Number(date.slice(8, 10)) < MONTHLY_WIN_CHECK_DAY) return [];
  const month = lastFinishedMonth(date);
  if (!(await claimMonthCheck(db, viewerId, month.key))) return [];
  try {
    return await awardLastMonthRankingWins(viewerId, month, db);
  } catch (error) {
    // Release the check (only if it is still ours) so the next visit retries.
    await db
      .update(users)
      .set({ rankingCheckedMonth: null })
      .where(and(eq(users.id, viewerId), eq(users.rankingCheckedMonth, month.key)))
      .catch(() => {});
    throw error;
  }
}

/** Computes and awards the wins of `month` the viewer does not own yet (see claimLastMonthRankingWins). */
async function awardLastMonthRankingWins(viewerId: string, month: RankingMonth, db: DbExecutor): Promise<UnlockedAchievement[]> {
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
