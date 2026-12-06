/**
 * The owner user of the single-user era. Relative imports only: the seed bundles this
 * file for the production container.
 */
import { eq, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "../../db/client";
import { users, type UserRow } from "../../db/schema";

/**
 * The owner user, created when missing (fresh install). Idempotent and race-safe:
 * a partial unique index allows a single `is_owner` row.
 */
export async function ensureOwnerUser(db: DbExecutor = getDb()): Promise<UserRow> {
  const find = async () => (await db.select().from(users).where(eq(users.isOwner, true)).limit(1))[0];
  const existing = await find();
  if (existing) return existing;
  await db
    .insert(users)
    .values({ isOwner: true })
    .onConflictDoNothing({ target: users.isOwner, where: sql`${users.isOwner}` });
  const owner = await find();
  if (!owner) throw new Error("Owner user could not be created");
  return owner;
}
