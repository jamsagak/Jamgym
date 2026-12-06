import { asc } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { athleteProfile, type AthleteProfileRow } from "@/db/schema";

export async function getProfileRow(db: DbExecutor): Promise<AthleteProfileRow | null> {
  const [row] = await db.select().from(athleteProfile).orderBy(asc(athleteProfile.updatedAt)).limit(1);
  return row ?? null;
}

/** Returns the single profile row, creating an empty one if needed. */
export async function ensureProfileRow(db: DbExecutor): Promise<AthleteProfileRow> {
  const existing = await getProfileRow(db);
  if (existing) return existing;
  const [created] = await db.insert(athleteProfile).values({}).returning();
  if (!created) throw new Error("Profile insert returned no row");
  return created;
}
