import { desc, eq } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { routines, type RoutineRow } from "@/db/schema";

export async function getActiveRoutineRow(db: DbExecutor): Promise<RoutineRow | null> {
  const [row] = await db
    .select()
    .from(routines)
    .where(eq(routines.active, true))
    .orderBy(desc(routines.createdAt))
    .limit(1);
  return row ?? null;
}
