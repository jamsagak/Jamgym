/**
 * Gym attendance: the dates a TNT-linked member entered the gym, the weekly visit goal and
 * the attendance streak (domain/attendance.ts).
 *
 * Visits come from TNT (contract: GET members/:id/visits?from=YYYY-MM-DD) and from the
 * /acceso welcome when it sees a GRANTED entry. Only the calendar date is stored: never the
 * time, the door, the QR payload or the member code, and nothing is logged about a member.
 * The visits route is newer than some TNT deploys: a TNT without it, an unknown member or
 * TNT being down are all "no new data", quietly (the gateway's circuit breaker still applies).
 */
import { getDb, type DbExecutor } from "@/db/client";
import {
  attendanceAchievements,
  computeAttendance,
  defaultWeeklyGoal,
  EARLIEST_GOAL_WEEK,
  isValidWeeklyGoal,
  weekOf,
  type AttendanceGoal,
  type AttendanceSummary,
} from "@/domain/attendance";
import { addDays } from "@/domain/dates";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { awardAchievements, type UnlockedAchievement } from "../gamification/service";
import { getActiveRoutineRow } from "../routines/repository";
import { getTntGateway } from "../tnt/gateway";
import { getActiveLink, listLinkedUserIds } from "../tnt/links";
import { isTntError, TNT_VISITS_MAX_DAYS } from "../tnt/port";
import {
  claimVisitSync,
  countVisitDaysForUsers,
  getVisitsSyncedThrough,
  insertGoalIfAbsent,
  insertVisitDates,
  listGoals,
  listVisitDates,
  setVisitsSyncedThrough,
  upsertGoal,
} from "./repository";

/** At most one TNT visits request per user in this window. */
export const VISITS_SYNC_INTERVAL_MS = 10 * 60_000;
/** Each sync asks again for the week before the last answered sync (late or corrected entries in TNT). */
export const VISITS_SYNC_OVERLAP_DAYS = 7;

export type VisitSyncResult =
  /** Asked TNT and stored the new dates. */
  | "synced"
  /** Synced less than VISITS_SYNC_INTERVAL_MS ago. */
  | "throttled"
  /** Not linked to a TNT member, or the TNT integration is off. */
  | "unlinked"
  /** This TNT has no visits route yet, or no longer knows the member. */
  | "unsupported"
  /** TNT down, slow or answering something unexpected: next sync after the interval. */
  | "unavailable";

const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The user's goal history; the first time, the default goal (the active routine's training
 * days, 1..6, or 3) is stored effective from the earliest week, so it covers all history.
 */
async function ensureGoals(db: DbExecutor, userId: string): Promise<AttendanceGoal[]> {
  const goals = await listGoals(db, userId);
  if (goals.length > 0) return goals;
  const routine = await getActiveRoutineRow(db, userId);
  await insertGoalIfAbsent(db, userId, { weeklyGoal: defaultWeeklyGoal(routine?.days.length ?? null), effectiveWeek: EARLIEST_GOAL_WEEK });
  return listGoals(db, userId);
}

async function summarize(db: DbExecutor, userId: string, date: string): Promise<AttendanceSummary> {
  const [goals, visits] = await Promise.all([ensureGoals(db, userId), listVisitDates(db, userId)]);
  return computeAttendance({ visits, goals, today: date });
}

/** Awards the visit and attendance-streak milestones reached (idempotent by code). */
async function awardAttendance(db: DbExecutor, userId: string, date: string): Promise<UnlockedAchievement[]> {
  const summary = await summarize(db, userId, date);
  return awardAchievements(db, userId, attendanceAchievements(summary), null);
}

/**
 * Imports the member's visits from TNT: only for a linked member, at most once per
 * VISITS_SYNC_INTERVAL_MS, incrementally (from a week before the last sync TNT answered, or
 * the last 400 days until TNT first answers: a visit the /acceso welcome recorded never
 * shortens that first import). Never throws for TNT problems.
 */
export async function syncVisits(userId: string, options: { now?: Date } = {}, db: DbExecutor = getDb()): Promise<VisitSyncResult> {
  const now = options.now ?? new Date();
  const gateway = getTntGateway();
  if (gateway.kind === "disabled") return "unlinked";
  const link = await getActiveLink(userId, db);
  if (!link) return "unlinked";
  if (!(await claimVisitSync(db, userId, now, VISITS_SYNC_INTERVAL_MS))) return "throttled";

  const date = today(now);
  const earliest = addDays(date, -TNT_VISITS_MAX_DAYS);
  const through = await getVisitsSyncedThrough(db, userId);
  const overlap = through ? addDays(through, -VISITS_SYNC_OVERLAP_DAYS) : earliest;
  const from = overlap > earliest ? overlap : earliest;

  let visits: string[];
  try {
    const result = await gateway.getMemberVisits(link.tntMemberId, from);
    if (!result.supported) return "unsupported";
    visits = result.visits;
  } catch (error) {
    if (isTntError(error, "not_found") || isTntError(error, "unsupported") || isTntError(error, "disabled")) return "unsupported";
    return "unavailable";
  }

  // Only dates inside the asked window and never after today (TNT's clock is not ours).
  const dates = [...new Set(visits)].filter((d) => VALID_DATE.test(d) && d >= from && d <= date);
  await insertVisitDates(db, userId, dates);
  await setVisitsSyncedThrough(db, userId, date);
  await awardAttendance(db, userId, date);
  return "synced";
}

/**
 * syncVisits for after(): never throws, never blocks the page. Logs only the failure kind
 * (no user or member ids).
 */
export async function syncVisitsInBackground(userId: string): Promise<void> {
  try {
    await syncVisits(userId);
  } catch (error) {
    console.warn("[attendance] visits sync failed:", error instanceof Error ? error.name : "error");
  }
}

/**
 * Records a visit seen by the /acceso welcome (a GRANTED entry): the entry's calendar date in
 * the app time zone, so the count updates right away. Returns the achievements it unlocked.
 */
export async function recordVisit(userId: string, date: string, db: DbExecutor = getDb()): Promise<UnlockedAchievement[]> {
  if (!VALID_DATE.test(date)) return [];
  const added = await insertVisitDates(db, userId, [date]);
  if (added === 0) return [];
  return awardAttendance(db, userId, today());
}

/**
 * The visit date of a GRANTED entry at `occurredAt` (TNT's ISO instant): its calendar day in
 * the app time zone, never later than today; null when it is not from today or yesterday
 * (the welcome only sees events of the last 12 hours) or cannot be read.
 */
export function accessVisitDate(occurredAt: string, now: Date = new Date()): string | null {
  const instant = new Date(occurredAt);
  if (Number.isNaN(instant.getTime())) return null;
  const current = today(now);
  const day = today(instant);
  const date = day > current ? current : day;
  return date >= addDays(current, -1) ? date : null;
}

export interface AttendanceView extends AttendanceSummary {
  /** Whether TNT ever answered with visits for this member (false: show how to start). */
  hasVisits: boolean;
}

/**
 * The attendance numbers for Hoy and Perfil. Null when attendance does not apply: not linked
 * to a TNT member, or the TNT integration is off. Reads stored data only (the sync runs in
 * the background).
 */
export async function getAttendance(userId: string, date: string = today(), db: DbExecutor = getDb()): Promise<AttendanceView | null> {
  if (getTntGateway().kind === "disabled") return null;
  const link = await getActiveLink(userId, db);
  if (!link) return null;
  const summary = await summarize(db, userId, date);
  return { ...summary, hasVisits: summary.totalVisits > 0 };
}

/**
 * Visit days in `[start, end]` of each of `userIds` (friends ranking), in two queries whatever
 * the number of people. Null for someone without a visits source: not linked to a TNT member,
 * or the TNT integration is off (stored visits would no longer be kept up to date).
 */
export async function getVisitDaysForUsers(
  userIds: readonly string[],
  range: { start: string; end: string },
  db: DbExecutor = getDb(),
): Promise<Map<string, number | null>> {
  const ids = [...new Set(userIds)];
  const result = new Map<string, number | null>(ids.map((id) => [id, null]));
  if (!ids.length || getTntGateway().kind === "disabled") return result;
  const linked = [...(await listLinkedUserIds(ids, db))];
  const counts = await countVisitDaysForUsers(db, linked, range.start, range.end);
  for (const id of linked) result.set(id, counts.get(id) ?? 0);
  return result;
}

export const INVALID_GOAL_MESSAGE = "Elige una meta de 1 a 7 días por semana.";

/**
 * Changes the weekly visit goal from the current week on; past weeks keep the goal they had.
 * Returns the achievements the new goal unlocked (e.g. this week now meets it).
 */
export async function setWeeklyGoal(userId: string, goal: unknown, date: string = today(), db: DbExecutor = getDb()): Promise<UnlockedAchievement[]> {
  if (!isValidWeeklyGoal(goal)) throw new UserFacingError(INVALID_GOAL_MESSAGE);
  // The first goal (default) must exist first, so the weeks before this one keep it.
  await ensureGoals(db, userId);
  await upsertGoal(db, userId, { weeklyGoal: goal, effectiveWeek: weekOf(date) });
  return awardAttendance(db, userId, date);
}
