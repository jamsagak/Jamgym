/**
 * Storage of gym visits (dates only) and the weekly visit goal history. No other module
 * writes these tables; the attendance service is the only data path to them.
 */
import { and, asc, between, count, eq, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { attendanceGoals, gymVisits, users } from "@/db/schema";
import type { AttendanceGoal } from "@/domain/attendance";

/** Every visit date of the user, ascending. */
export async function listVisitDates(db: DbExecutor, userId: string): Promise<string[]> {
  const rows = await db.select({ date: gymVisits.visitDate }).from(gymVisits).where(eq(gymVisits.userId, userId)).orderBy(asc(gymVisits.visitDate));
  return rows.map((r) => r.date);
}

/** Number of distinct visit dates (each one is worth XP_PER_VISIT). */
export async function countVisits(db: DbExecutor, userId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(gymVisits).where(eq(gymVisits.userId, userId));
  return row?.n ?? 0;
}

/**
 * Number of visit dates in `[start, end]` of each of `userIds`, counted in SQL in one query
 * (one row per user and date, so count = distinct days; users without visits are absent).
 */
export async function countVisitDaysForUsers(db: DbExecutor, userIds: readonly string[], start: string, end: string): Promise<Map<string, number>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map();
  const rows = await db
    .select({ userId: gymVisits.userId, days: count() })
    .from(gymVisits)
    .where(and(inArray(gymVisits.userId, ids), between(gymVisits.visitDate, start, end)))
    .groupBy(gymVisits.userId);
  return new Map(rows.map((r) => [r.userId, r.days]));
}

/**
 * SQL subquery (for aggregate rankings): one row `(user_id, days)` per user of `userIdsSql`
 * (a `select user_id …`) with their visit dates in `[start, end]` (one row per user and date,
 * so the count is distinct days). Users without visits have no row.
 */
export function visitDaysByUserSql(userIdsSql: SQL, start: string, end: string): SQL {
  return sql`select ${gymVisits.userId} as user_id, count(*)::int as days
    from ${gymVisits}
    where ${gymVisits.userId} in (${userIdsSql}) and ${gymVisits.visitDate} between ${start} and ${end}
    group by ${gymVisits.userId}`;
}

/** App date of the last visits sync TNT answered (null: never imported). */
export async function getVisitsSyncedThrough(db: DbExecutor, userId: string): Promise<string | null> {
  const [row] = await db.select({ through: users.visitsSyncedThrough }).from(users).where(eq(users.id, userId));
  return row?.through ?? null;
}

/** Records that TNT answered the visits up to `date` (the app's today). */
export async function setVisitsSyncedThrough(db: DbExecutor, userId: string, date: string): Promise<void> {
  await db.update(users).set({ visitsSyncedThrough: date }).where(eq(users.id, userId));
}

/** Inserts the dates that are not stored yet; returns how many were new. */
export async function insertVisitDates(db: DbExecutor, userId: string, dates: readonly string[]): Promise<number> {
  if (dates.length === 0) return 0;
  const inserted = await db
    .insert(gymVisits)
    .values(dates.map((visitDate) => ({ userId, visitDate })))
    .onConflictDoNothing({ target: [gymVisits.userId, gymVisits.visitDate] })
    .returning({ date: gymVisits.visitDate });
  return inserted.length;
}

export async function listGoals(db: DbExecutor, userId: string): Promise<AttendanceGoal[]> {
  return db
    .select({ weeklyGoal: attendanceGoals.weeklyGoal, effectiveWeek: attendanceGoals.effectiveWeek })
    .from(attendanceGoals)
    .where(eq(attendanceGoals.userId, userId))
    .orderBy(asc(attendanceGoals.effectiveWeek));
}

/** Inserts a goal row unless that week already has one (the first, default goal). */
export async function insertGoalIfAbsent(db: DbExecutor, userId: string, goal: AttendanceGoal): Promise<void> {
  await db
    .insert(attendanceGoals)
    .values({ userId, weeklyGoal: goal.weeklyGoal, effectiveWeek: goal.effectiveWeek })
    .onConflictDoNothing({ target: [attendanceGoals.userId, attendanceGoals.effectiveWeek] });
}

/** Sets the goal from `goal.effectiveWeek` on (a second change in the same week replaces the first). */
export async function upsertGoal(db: DbExecutor, userId: string, goal: AttendanceGoal): Promise<void> {
  await db
    .insert(attendanceGoals)
    .values({ userId, weeklyGoal: goal.weeklyGoal, effectiveWeek: goal.effectiveWeek })
    .onConflictDoUpdate({ target: [attendanceGoals.userId, attendanceGoals.effectiveWeek], set: { weeklyGoal: goal.weeklyGoal } });
}

/**
 * Claims the user's visits sync: sets visits_synced_at to `now` only when the last sync is
 * older than `intervalMs` (or never happened). False = synced recently (or another request
 * just claimed it), so concurrent page loads never ask TNT twice.
 */
export async function claimVisitSync(db: DbExecutor, userId: string, now: Date, intervalMs: number): Promise<boolean> {
  const rows = await db
    .update(users)
    .set({ visitsSyncedAt: now })
    .where(and(eq(users.id, userId), or(isNull(users.visitsSyncedAt), lt(users.visitsSyncedAt, new Date(now.getTime() - intervalMs)))))
    .returning({ id: users.id });
  return rows.length > 0;
}
