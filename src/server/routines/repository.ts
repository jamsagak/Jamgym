import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { routines, type RoutineRow } from "@/db/schema";
import { today } from "../clock";
import { memoizePoolRead } from "../requestMemo";

/**
 * Calendar date (app time zone) the routine became the active one: its last activation (a saved
 * routine made active again, a trainer's routine accepted), else its creation.
 */
export function routineStartedOn(row: Pick<RoutineRow, "activatedAt" | "createdAt">): string {
  return today(row.activatedAt ?? row.createdAt);
}

/** Columns that mark a routine as the active one from now on (with `active: true`). */
export const activation = () => ({ active: true, activatedAt: new Date(), deactivatedAt: null });
/** Columns that mark the active routine as replaced (with the update's `active = true` filter). */
export const deactivation = () => ({ active: false, deactivatedAt: new Date() });

/** A routine the person trained with before the active one, with the dates it was active. */
export interface PastRoutinePeriod {
  days: RoutineRow["days"];
  /** First active day (app time zone). */
  from: string;
  /** Day another routine replaced it (that day already belongs to the next routine). */
  until: string;
}

/**
 * Routines that were active before and were replaced (newest first). Only replacements recorded
 * since `deactivated_at` exists are known; older history is simply absent.
 */
export async function getPastRoutinePeriods(db: DbExecutor, userId: string): Promise<PastRoutinePeriod[]> {
  const rows = await db
    .select({ days: routines.days, activatedAt: routines.activatedAt, createdAt: routines.createdAt, deactivatedAt: routines.deactivatedAt })
    .from(routines)
    .where(and(eq(routines.userId, userId), eq(routines.active, false), isNotNull(routines.deactivatedAt)))
    .orderBy(desc(routines.deactivatedAt));
  return rows.flatMap((r) => {
    const from = routineStartedOn(r);
    const until = today(r.deactivatedAt!);
    return from < until ? [{ days: r.days, from, until }] : [];
  });
}

/** The user's newest active routine. Memoised per page render on the pool (requestMemo.ts); treat it as read-only. */
export const getActiveRoutineRow = memoizePoolRead(async (db: DbExecutor, userId: string): Promise<RoutineRow | null> => {
  const [row] = await db
    .select()
    .from(routines)
    .where(and(eq(routines.userId, userId), eq(routines.active, true)))
    .orderBy(desc(routines.createdAt))
    .limit(1);
  return row ?? null;
});

/**
 * Active routine of each of `userIds` in one query, keyed by user id (users without one are
 * absent). Same pick as getActiveRoutineRow: the newest active routine.
 */
export async function getActiveRoutineRows(db: DbExecutor, userIds: string[]): Promise<Map<string, RoutineRow>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map();
  const rows = await db
    .selectDistinctOn([routines.userId])
    .from(routines)
    .where(and(inArray(routines.userId, ids), eq(routines.active, true)))
    .orderBy(asc(routines.userId), desc(routines.createdAt));
  return new Map(rows.map((r) => [r.userId, r]));
}
