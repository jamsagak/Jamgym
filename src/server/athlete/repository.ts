import { eq } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { athleteProfile, type AthleteProfileRow } from "@/db/schema";
import { memoizePoolRead } from "../requestMemo";

export async function getProfileRow(db: DbExecutor, userId: string): Promise<AthleteProfileRow | null> {
  const [row] = await db.select().from(athleteProfile).where(eq(athleteProfile.userId, userId)).limit(1);
  return row ?? null;
}

/**
 * Returns the user's profile, creating an empty one if needed (new users start with onboarding).
 * Memoised per page render on the pool (requestMemo.ts); treat the row as read-only.
 */
export const ensureProfileRow = memoizePoolRead(async (db: DbExecutor, userId: string): Promise<AthleteProfileRow> => {
  const existing = await getProfileRow(db, userId);
  if (existing) return existing;
  // Concurrent first loads race here: the unique user_id keeps a single row.
  await db.insert(athleteProfile).values({ userId }).onConflictDoNothing({ target: athleteProfile.userId });
  const created = await getProfileRow(db, userId);
  if (!created) throw new Error("Profile insert returned no row");
  return created;
});
