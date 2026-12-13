/**
 * The single place that decides what a viewer may see of another person: it resolves
 * the relation (blocks, friendship) and the target's privacy settings, then applies
 * the pure rule in domain/privacy.ts. Every service that reads another user's data
 * (friend profile, achievements, routine copy, "amigos que entrenan hoy") goes through it.
 */
import { and, eq, notExists, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { friendships, userBlocks, type FriendshipRow } from "@/db/schema";
import { decideProfileAccess, type PrivacySettings, type ProfileAccess, type Relation } from "@/domain/privacy";
import { memoizePoolRead } from "../requestMemo";
import { getPrivacySettings } from "./privacy";

/**
 * Serializes every change to the relation between two people (requests, answers,
 * removal, blocking) for the rest of the transaction. Callers re-read state after it.
 */
export async function lockPair(tx: DbExecutor, a: string, b: string): Promise<void> {
  const [low, high] = [a, b].sort();
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`friendship:${low}:${high}`}))`);
}

/** SQL condition: no block exists between `a` and `b` in either direction. */
export function noBlockBetween(a: AnyColumn | SQL | string, b: AnyColumn | SQL | string): SQL {
  return notExists(
    sql`(select 1 from ${userBlocks} where (${userBlocks.blockerId} = ${a} and ${userBlocks.blockedId} = ${b}) or (${userBlocks.blockerId} = ${b} and ${userBlocks.blockedId} = ${a}))`,
  );
}

/** The friendship row between two people (either direction), or null. */
export async function getFriendshipBetween(db: DbExecutor, a: string, b: string): Promise<FriendshipRow | null> {
  const [row] = await db
    .select()
    .from(friendships)
    .where(
      or(
        and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)),
        and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** "blocking" when `viewer` blocked `target`, "blocked_by" when `target` blocked `viewer`, else null. */
export async function blockStateBetween(db: DbExecutor, viewer: string, target: string): Promise<"blocking" | "blocked_by" | null> {
  const rows = await db
    .select({ blockerId: userBlocks.blockerId })
    .from(userBlocks)
    .where(
      or(
        and(eq(userBlocks.blockerId, viewer), eq(userBlocks.blockedId, target)),
        and(eq(userBlocks.blockerId, target), eq(userBlocks.blockedId, viewer)),
      ),
    );
  // Being blocked wins: the viewer must not learn anything about someone who blocked them.
  if (rows.some((r) => r.blockerId === target)) return "blocked_by";
  if (rows.some((r) => r.blockerId === viewer)) return "blocking";
  return null;
}

export async function relationBetween(viewerId: string, targetId: string, db: DbExecutor = getDb()): Promise<Relation> {
  if (viewerId === targetId) return "self";
  const block = await blockStateBetween(db, viewerId, targetId);
  if (block) return block;
  const row = await getFriendshipBetween(db, viewerId, targetId);
  if (!row || row.status === "declined") return "none";
  if (row.status === "accepted") return "friends";
  return row.requesterId === viewerId ? "request_sent" : "request_received";
}

export interface ViewerAccess {
  relation: Relation;
  settings: PrivacySettings;
  access: ProfileAccess;
}

/** What `viewerId` may see of `targetId` (the only entry point to friends' data). */
export async function getViewerAccess(viewerId: string, targetId: string, db: DbExecutor = getDb()): Promise<ViewerAccess> {
  const [relation, settings] = await Promise.all([relationBetween(viewerId, targetId, db), getPrivacySettings(targetId, db)]);
  return { relation, settings, access: decideProfileAccess(relation, settings) };
}

/**
 * Ids of the user's accepted friends. Pairs with a block in either direction are left
 * out even if an accepted row survived (defence in depth: blocking deletes it).
 */
export async function listFriendIds(userId: string, db: DbExecutor = getDb()): Promise<string[]> {
  // A copy, so callers may change their list without touching the memoised one.
  return [...(await friendIdsOf(db, userId))];
}

/** Memoised per page render on the pool (requestMemo.ts): Juntos and Hoy ask for it up to five times. */
const friendIdsOf = memoizePoolRead(async (db: DbExecutor, userId: string): Promise<string[]> => {
  const rows = await db
    .select({
      other: sql<string>`case when ${friendships.requesterId} = ${userId} then ${friendships.addresseeId} else ${friendships.requesterId} end`,
    })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)),
        noBlockBetween(friendships.requesterId, friendships.addresseeId),
      ),
    );
  return rows.map((r) => r.other);
});
