import { and, desc, eq } from "drizzle-orm";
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
