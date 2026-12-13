/**
 * Weekly plan adherence among friends: sessions done versus sessions planned in each
 * person's active routine. It counts showing up, never how much anyone lifts, and gives no
 * XP. Every query is batched (one per kind of data, whatever the number of friends).
 *
 * Known gaps (accepted for v1):
 * - `planned` comes from the routine's scheduled weekdays (like the training streak), while
 *   the `train_days` mission still uses the athlete profile's `daysPerWeek`.
 * - There is no routine history: a routine switched mid-week starts counting on the day it
 *   was created, so that week's earlier sessions drop out of `done`.
 */
import { getDb, type DbExecutor } from "@/db/client";
import type { RoutineRow } from "@/db/schema";
import { addDays, isoWeekKey, isoWeekRange } from "@/domain/dates";
import { decideProfileAccess } from "@/domain/privacy";
import { planStartDate } from "@/domain/routineWeek";
import { planAdherence, rankAdherence } from "@/domain/together";
import { today } from "../clock";
import { getActiveRoutineRow, getActiveRoutineRows } from "../routines/repository";
import { listFriendIds } from "../social/access";
import { getPrivacySettingsMap } from "../social/privacy";
import { getTrainedDatesForUsers } from "../workouts/repository";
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

export interface RankingEntry {
  person: PublicPerson;
  /** The viewer's own row. */
  self: boolean;
  planned: number;
  done: number;
  /** Competition ranking (1, 1, 3). */
  rank: number;
}

export interface WeeklyRanking {
  weekKey: string;
  /** Empty when fewer than two people qualify (the UI shows the empty copy). */
  entries: RankingEntry[];
}

/** Adherence of one routine in the ISO week `[start, end]`, counting only on-time logs. */
function adherenceOf(routine: RoutineRow, trainedDates: readonly string[], week: { start: string; end: string }) {
  return planAdherence({
    scheduledDays: routine.days.map((d) => d.dayOfWeek),
    trainedDates,
    weekStart: week.start,
    weekEnd: week.end,
    routineStartedOn: today(routine.createdAt),
  });
}

/**
 * The user's own progress in the ISO week of `weekOf` (self only, no rank). Uses the same
 * on-time rule as the ranking, so this week's bar matches next week's "Semana pasada", and
 * days before the routine started never count. Null without an active routine.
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
    routineStartedOn: today(routine.createdAt),
    today: weekOf,
  });
  return { planned, done, startsOn };
}

/**
 * Ranking of the ISO week of `weekOf` (default: last week; callers always pass a closed
 * week, so nobody is ranked on a half-played week).
 *
 * Participants: the viewer plus friends whose access includes both workouts and routine
 * (activity "nobody" turns both off). Everyone needs an active routine. People with nothing
 * planned or nothing done are left out (nobody is shown with "0%"), and with fewer than two
 * entries left the ranking is empty. Only on-time logs count (no back-filling a closed week).
 */
export async function getWeeklyRanking(
  viewerId: string,
  weekOf: string = addDays(today(), -7),
  db: DbExecutor = getDb(),
): Promise<WeeklyRanking> {
  const week = isoWeekRange(weekOf);
  const weekKey = isoWeekKey(week.start);

  // listFriendIds = accepted friendship with no block either way, i.e. relation "friends".
  const friendIds = await listFriendIds(viewerId, db);
  if (!friendIds.length) return { weekKey, entries: [] };
  const settings = await getPrivacySettingsMap(friendIds, db);
  const sharing = friendIds.filter((id) => {
    const access = decideProfileAccess("friends", settings.get(id)!);
    return access.workouts && access.routine;
  });
  if (!sharing.length) return { weekKey, entries: [] };

  const ids = [viewerId, ...sharing];
  const [routines, trainedDates, people] = await Promise.all([
    getActiveRoutineRows(db, ids),
    getTrainedDatesForUsers(db, ids, week.start, week.end, { onTimeOnly: true }),
    getPublicPeople(db, ids),
  ]);

  const candidates = ids.flatMap((id) => {
    const routine = routines.get(id);
    const person = people.get(id);
    if (!routine || !person) return [];
    const { planned, done } = adherenceOf(routine, trainedDates.get(id) ?? [], week);
    // The key only breaks ties (alphabetical by username); the user id keeps it unique.
    return [{ key: `${person.username}\u0000${id}`, person, self: id === viewerId, planned, done }];
  });

  const ranked = rankAdherence(candidates);
  if (ranked.length < 2) return { weekKey, entries: [] };
  return {
    weekKey,
    entries: ranked.map((e) => ({ person: e.person, self: e.self, planned: e.planned, done: e.done, rank: e.rank })),
  };
}
