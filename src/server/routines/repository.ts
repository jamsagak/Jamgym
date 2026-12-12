import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { routines, type RoutineRow } from "@/db/schema";

export async function getActiveRoutineRow(db: DbExecutor, userId: string): Promise<RoutineRow | null> {
  const [row] = await db
    .select()
    .from(routines)
    .where(and(eq(routines.userId, userId), eq(routines.active, true)))
    .orderBy(desc(routines.createdAt))
    .limit(1);
  return row ?? null;
}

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
