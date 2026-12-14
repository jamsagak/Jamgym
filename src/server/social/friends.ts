/**
 * Mutual friendships: requests (send / accept / decline / cancel), removing friends,
 * blocking and username search. The acting user always comes from the session; any
 * id received from the client (a request id) is checked against that user here.
 */
import { and, asc, desc, eq, inArray, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { friendships, tntMemberLinks, tntMembershipCache, userBlocks, userPrivacy, users } from "@/db/schema";
import { normalizeUsername, SEARCH_PREFIX_MIN, USERNAME_MIN } from "@/domain/username";
import { UserFacingError } from "../errors";
import { createRateLimiter } from "../rateLimit";
import { customAvatarColumns, personImage } from "../users/avatars";
import type { AvatarSource } from "@/domain/avatar";
import {
  blockStateBetween,
  getFriendshipBetween,
  getViewerAccess,
  listFriendIds,
  lockPair,
  noBlockBetween,
} from "./access";
import { createNotification, deleteEntityNotifications, deleteNotificationsBetween, markRequestNotificationsRead } from "./notifications";
import { getPrivacySettings } from "./privacy";
import { findUserIdByInviteToken, findUserIdByUsername } from "./usernames";
import { cancelTogetherBetween } from "../together/invites";
import { hiddenFromViewer, type Relation } from "@/domain/privacy";

/** A declined request can be sent again after this many days. */
export const DECLINED_COOLDOWN_DAYS = 30;
/** Maximum outgoing pending requests (anti-spam). */
export const MAX_PENDING_SENT = 30;

const UUID_RE = /^[0-9a-f-]{36}$/i;

export interface PersonCard {
  userId: string;
  username: string;
  name: string | null;
  image: string | null;
}

const personColumns = { userId: users.id, username: users.username, name: users.name, image: users.image, ...customAvatarColumns };

function toCard(row: { userId: string; username: string | null; name: string | null } & AvatarSource): PersonCard {
  return { userId: row.userId, username: row.username ?? "", name: row.name, image: personImage(row) };
}

/** Same answer as an unknown username, so a hidden person's account is never confirmed. */
const NOT_FOUND = "No encontré a esa persona.";

/**
 * Resolves a username to a user the actor may interact with. Someone who blocked the actor,
 * and a stranger hidden from search (hiddenFromViewer), answer exactly like an unknown
 * username, so no action by username confirms that a hidden account exists.
 * `allowHidden`: the caller applies its own hidden-person rule (friend requests).
 */
export async function requireTarget(actorId: string, username: string, options: { allowHidden?: boolean } = {}): Promise<string> {
  const targetId = await findUserIdByUsername(username);
  if (!targetId) throw new UserFacingError(NOT_FOUND);
  const { relation, settings } = await getViewerAccess(actorId, targetId, getDb());
  if (relation === "blocked_by") throw new UserFacingError(NOT_FOUND);
  if (!options.allowHidden && hiddenFromViewer(relation, settings)) throw new UserFacingError(NOT_FOUND);
  return targetId;
}

export type SendRequestResult = "sent" | "accepted" | "already_sent" | "already_friends";

/**
 * Sends a friend request to `username`. If that person had already requested the
 * actor, both want it: the friendship is accepted straight away.
 *
 * People who turned off "Aparecer en la búsqueda" cannot be requested by username
 * (unless a request between both is already pending): only through their personal
 * invite link or QR (sendFriendRequestByInvite). The refusal is the neutral "not found".
 */
export async function sendFriendRequest(actorId: string, username: string, now: Date = new Date()): Promise<SendRequestResult> {
  // Hidden people are checked inside the request's lock (a pending request still answers).
  const targetId = await requireTarget(actorId, username, { allowHidden: true });
  return sendRequestTo(actorId, targetId, "username", now);
}

/**
 * Sends a friend request to the owner of a personal invite token (/amigos/agregar/<token>),
 * whether or not they appear in search: having their link is their consent.
 */
export async function sendFriendRequestByInvite(actorId: string, token: string, now: Date = new Date()): Promise<SendRequestResult> {
  const targetId = await findUserIdByInviteToken(String(token ?? ""));
  if (!targetId) throw new UserFacingError("Este enlace no es válido o ya venció. Pide a tu amigo su enlace actual.");
  if ((await blockStateBetween(getDb(), actorId, targetId)) === "blocked_by") throw new UserFacingError(NOT_FOUND);
  return sendRequestTo(actorId, targetId, "invite", now);
}

async function sendRequestTo(
  actorId: string,
  targetId: string,
  via: "username" | "invite",
  now: Date,
): Promise<SendRequestResult> {
  if (targetId === actorId) throw new UserFacingError("No puedes enviarte una solicitud a ti mismo.");

  return getDb().transaction(async (tx) => {
    // Every change to this pair (including blocking) is serialized by the same lock,
    // so the block check below cannot race with a block being created.
    await lockPair(tx, actorId, targetId);
    const block = await blockStateBetween(tx, actorId, targetId);
    if (block === "blocked_by") throw new UserFacingError(NOT_FOUND);
    if (block === "blocking") throw new UserFacingError("Has bloqueado a esta persona. Desbloquéala para enviarle una solicitud.");
    const existing = await getFriendshipBetween(tx, actorId, targetId);
    // Hidden from search: only their link reaches them by name (a live request or friendship still answers).
    const live = existing?.status === "accepted" || existing?.status === "pending";
    if (via === "username" && !live && !(await getPrivacySettings(targetId, tx)).discoverable) {
      throw new UserFacingError(NOT_FOUND);
    }

    if (existing?.status === "accepted") return "already_friends";
    if (existing?.status === "pending" && existing.requesterId === actorId) return "already_sent";
    if (existing?.status === "pending") {
      // They asked first: accept.
      const updated = await tx
        .update(friendships)
        .set({ status: "accepted", respondedAt: now })
        .where(and(eq(friendships.id, existing.id), eq(friendships.status, "pending")))
        .returning({ id: friendships.id });
      if (!updated.length) throw new UserFacingError("La solicitud ha cambiado. Inténtalo de nuevo.");
      await markRequestNotificationsRead(tx, actorId, existing.id);
      await createNotification(tx, { userId: targetId, type: "friend_accepted", actorUserId: actorId, entityId: existing.id });
      return "accepted";
    }

    const [{ pending } = { pending: 0 }] = await tx
      .select({ pending: sql<number>`count(*)::int` })
      .from(friendships)
      .where(and(eq(friendships.requesterId, actorId), eq(friendships.status, "pending")));
    if (pending >= MAX_PENDING_SENT) {
      throw new UserFacingError("Tienes demasiadas solicitudes pendientes. Espera a que respondan o cancela alguna.");
    }

    if (existing?.status === "declined") {
      const declinedMyRequest = existing.requesterId === actorId;
      const since = existing.respondedAt ?? existing.createdAt;
      if (declinedMyRequest && now.getTime() - since.getTime() < DECLINED_COOLDOWN_DAYS * 86_400_000) {
        throw new UserFacingError("Ya enviaste una solicitud a esta persona hace poco.");
      }
      await tx
        .update(friendships)
        .set({ requesterId: actorId, addresseeId: targetId, status: "pending", createdAt: now, respondedAt: null })
        .where(eq(friendships.id, existing.id));
      // The row is reused: drop the earlier request's notifications, or both would read as pending.
      await deleteEntityNotifications(tx, ["friend_request"], existing.id);
      await createNotification(tx, { userId: targetId, type: "friend_request", actorUserId: actorId, entityId: existing.id });
      return "sent";
    }

    const [created] = await tx
      .insert(friendships)
      .values({ requesterId: actorId, addresseeId: targetId, status: "pending", createdAt: now })
      .returning({ id: friendships.id });
    if (!created) throw new Error("Friendship insert returned no row");
    await createNotification(tx, { userId: targetId, type: "friend_request", actorUserId: actorId, entityId: created.id });
    return "sent";
  });
}

/** A pending request the actor received (by id) from someone not blocked either way, or a "not found" error. */
async function requireReceivedRequest(actorId: string, requestId: string, db: DbExecutor = getDb()) {
  if (!UUID_RE.test(String(requestId))) throw new UserFacingError("Solicitud no encontrada.");
  const [row] = await db
    .select()
    .from(friendships)
    .where(
      and(
        eq(friendships.id, requestId),
        eq(friendships.addresseeId, actorId),
        eq(friendships.status, "pending"),
        noBlockBetween(friendships.requesterId, friendships.addresseeId),
      ),
    )
    .limit(1);
  if (!row) throw new UserFacingError("Solicitud no encontrada.");
  return row;
}

export async function acceptFriendRequest(actorId: string, requestId: string, now: Date = new Date()): Promise<void> {
  const { requesterId } = await requireReceivedRequest(actorId, requestId);
  await getDb().transaction(async (tx) => {
    await lockPair(tx, actorId, requesterId);
    // Re-checked under the lock: still pending, still addressed to the actor, no block since.
    const row = await requireReceivedRequest(actorId, requestId, tx);
    await tx
      .update(friendships)
      .set({ status: "accepted", respondedAt: now })
      .where(and(eq(friendships.id, row.id), eq(friendships.status, "pending")));
    await markRequestNotificationsRead(tx, actorId, row.id);
    await createNotification(tx, { userId: row.requesterId, type: "friend_accepted", actorUserId: actorId, entityId: row.id });
  });
}

/** Declines a received request. The requester is not notified and cannot re-send it for 30 days. */
export async function declineFriendRequest(actorId: string, requestId: string, now: Date = new Date()): Promise<void> {
  const { requesterId } = await requireReceivedRequest(actorId, requestId);
  await getDb().transaction(async (tx) => {
    await lockPair(tx, actorId, requesterId);
    const updated = await tx
      .update(friendships)
      .set({ status: "declined", respondedAt: now })
      .where(and(eq(friendships.id, requestId), eq(friendships.addresseeId, actorId), eq(friendships.status, "pending")))
      .returning({ id: friendships.id });
    if (!updated.length) throw new UserFacingError("Solicitud no encontrada.");
    await markRequestNotificationsRead(tx, actorId, requestId);
  });
}

/** Cancels a request the actor sent (and removes the other person's notification). */
export async function cancelFriendRequest(actorId: string, requestId: string): Promise<void> {
  if (!UUID_RE.test(String(requestId))) throw new UserFacingError("Solicitud no encontrada.");
  const mine = and(eq(friendships.id, requestId), eq(friendships.requesterId, actorId), eq(friendships.status, "pending"));
  const db = getDb();
  const [found] = await db.select({ addresseeId: friendships.addresseeId }).from(friendships).where(mine).limit(1);
  if (!found) throw new UserFacingError("Solicitud no encontrada.");
  await db.transaction(async (tx) => {
    await lockPair(tx, actorId, found.addresseeId);
    const deleted = await tx.delete(friendships).where(mine).returning({ addresseeId: friendships.addresseeId });
    const row = deleted[0];
    if (!row) throw new UserFacingError("Solicitud no encontrada.");
    await deleteNotificationsBetween(tx, actorId, row.addresseeId, ["friend_request"]);
  });
}

export async function removeFriend(actorId: string, username: string): Promise<void> {
  // Block-aware: someone who blocked the actor is "not found", like everywhere else.
  const targetId = await requireTarget(actorId, username);
  const deleted = await getDb().transaction(async (tx) => {
    await lockPair(tx, actorId, targetId);
    const removed = await tx
      .delete(friendships)
      .where(
        and(
          eq(friendships.status, "accepted"),
          or(
            and(eq(friendships.requesterId, actorId), eq(friendships.addresseeId, targetId)),
            and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, actorId)),
          ),
        ),
      )
      .returning({ id: friendships.id });
    // Only a real unfriending touches Together rows (non-friends have nothing live).
    if (removed.length) await cancelTogetherBetween(tx, actorId, targetId, actorId);
    return removed;
  });
  if (!deleted.length) throw new UserFacingError("No son amigos.");
}

/**
 * Blocks `username`: removes the friendship and any pending request between both, cancels
 * their live "Entrenar juntos" invites and challenges, and deletes every notification
 * between them. Neither can find, request or see the other afterwards.
 * A declined request is kept so blocking and unblocking cannot skip the re-send cooldown.
 *
 * Unknown usernames are a silent no-op with the same response. When the target already
 * blocked the actor, only the actor's own block is stored (their block already cleared
 * everything else), so it still holds if they unblock later; nothing is revealed, because
 * being blocked wins in every read (blockStateBetween).
 */
export async function blockUser(actorId: string, username: string): Promise<void> {
  const targetId = await findUserIdByUsername(username);
  if (targetId === actorId) throw new UserFacingError("No puedes bloquearte a ti mismo.");
  if (!targetId) return;
  await getDb().transaction(async (tx) => {
    await lockPair(tx, actorId, targetId);
    const blockedBy = (await blockStateBetween(tx, actorId, targetId)) === "blocked_by";
    await tx.insert(userBlocks).values({ blockerId: actorId, blockedId: targetId }).onConflictDoNothing();
    // They blocked the actor: their block already removed everything between both.
    if (blockedBy) return;
    // No canceller recorded: the blocked person must not learn who ended it.
    await cancelTogetherBetween(tx, actorId, targetId, null);
    await tx
      .delete(friendships)
      .where(
        and(
          ne(friendships.status, "declined"),
          or(
            and(eq(friendships.requesterId, actorId), eq(friendships.addresseeId, targetId)),
            and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, actorId)),
          ),
        ),
      );
    await deleteNotificationsBetween(tx, actorId, targetId);
  });
}

/** Removes the actor's block on `username`. Idempotent and silent (same response whoever the target is). */
export async function unblockUser(actorId: string, username: string): Promise<void> {
  const targetId = await findUserIdByUsername(username);
  if (!targetId) return;
  await getDb()
    .delete(userBlocks)
    .where(and(eq(userBlocks.blockerId, actorId), eq(userBlocks.blockedId, targetId)));
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

/** The user's friends by username; `limit` caps the rows read (previews), unlimited by default. */
export async function listFriends(userId: string, options: { limit?: number } = {}): Promise<PersonCard[]> {
  const ids = await listFriendIds(userId);
  if (!ids.length) return [];
  const query = getDb().select(personColumns).from(users).where(inArray(users.id, ids)).orderBy(asc(users.username), asc(users.id));
  const rows = options.limit === undefined ? await query : await query.limit(Math.max(0, Math.floor(options.limit)));
  return rows.map(toCard);
}

export interface FriendRequestView extends PersonCard {
  requestId: string;
  createdAt: Date;
}

const toRequestView = (r: Parameters<typeof toCard>[0] & { requestId: string; createdAt: Date }): FriendRequestView => ({
  ...toCard(r),
  requestId: r.requestId,
  createdAt: r.createdAt,
});

/**
 * Pending requests the user received (newest first) from people not blocked either way.
 * `limit` caps the rows read (the Juntos preview); getFriendCounts().pendingReceived is the total.
 */
export async function listReceivedFriendRequests(userId: string, options: { limit?: number } = {}): Promise<FriendRequestView[]> {
  const query = getDb()
    .select({ ...personColumns, requestId: friendships.id, createdAt: friendships.createdAt })
    .from(friendships)
    .innerJoin(users, eq(users.id, friendships.requesterId))
    .where(and(eq(friendships.addresseeId, userId), eq(friendships.status, "pending"), noBlockBetween(friendships.requesterId, userId)))
    .orderBy(desc(friendships.createdAt), asc(friendships.id));
  const rows = options.limit === undefined ? await query : await query.limit(Math.max(0, Math.floor(options.limit)));
  return rows.map(toRequestView);
}

export async function listFriendRequests(userId: string): Promise<{ received: FriendRequestView[]; sent: FriendRequestView[] }> {
  const db = getDb();
  const received = await listReceivedFriendRequests(userId);
  const sent = await db
    .select({ ...personColumns, requestId: friendships.id, createdAt: friendships.createdAt })
    .from(friendships)
    .innerJoin(users, eq(users.id, friendships.addresseeId))
    .where(and(eq(friendships.requesterId, userId), eq(friendships.status, "pending"), noBlockBetween(friendships.addresseeId, userId)))
    .orderBy(desc(friendships.createdAt));
  return { received, sent: sent.map(toRequestView) };
}

export async function listBlockedUsers(userId: string): Promise<PersonCard[]> {
  const rows = await getDb()
    .select(personColumns)
    .from(userBlocks)
    .innerJoin(users, eq(users.id, userBlocks.blockedId))
    .where(eq(userBlocks.blockerId, userId))
    .orderBy(asc(users.username));
  return rows.map(toCard);
}

export interface FriendCounts {
  friends: number;
  pendingReceived: number;
}

export async function getFriendCounts(userId: string): Promise<FriendCounts> {
  const db = getDb();
  const [friends, [received]] = await Promise.all([
    listFriendIds(userId, db),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(friendships)
      .where(and(eq(friendships.addresseeId, userId), eq(friendships.status, "pending"), noBlockBetween(friendships.requesterId, userId))),
  ]);
  return { friends: friends.length, pendingReceived: received?.n ?? 0 };
}

export interface SearchResult extends PersonCard {
  relation: Relation;
  /** The pending request between both (request_sent / request_received), so the result can answer it. */
  requestId: string | null;
}

/** Searches allowed per user and minute (anti-enumeration). */
export const SEARCH_LIMIT_PER_MINUTE = 30;
export const searchRateLimiter = createRateLimiter({ limit: SEARCH_LIMIT_PER_MINUTE, windowMs: 60_000 });

/** The friendship row between the searcher and one result (at most one per pair: friendships_pair_idx). */
export interface SearchFriendship {
  id: string;
  status: string;
  requesterId: string;
}

/**
 * Relation of a search result to the searcher, from the friendship row between both (same
 * labels as relationBetween). Blocked pairs never reach this: the search query excludes them
 * in the same statement, so there is no "blocking" / "blocked_by" result.
 */
export function searchRelation(actorId: string, friendship: SearchFriendship | null): Pick<SearchResult, "relation" | "requestId"> {
  if (!friendship || friendship.status === "declined") return { relation: "none", requestId: null };
  if (friendship.status === "accepted") return { relation: "friends", requestId: null };
  return { relation: friendship.requesterId === actorId ? "request_sent" : "request_received", requestId: friendship.id };
}

/**
 * Username search: exact match (3+ characters) or prefix (5+ characters), at most 10
 * results, rate-limited per user. Never by email or name, never everyone. Excludes
 * people who opted out of search (privacy "discoverable"), people who blocked the
 * searcher or whom the searcher blocked, and linked TNT members whose last membership
 * answer says it is not current (lapsed members). Existing friendships are untouched.
 *
 * One query whatever the number of results: each result's friendship with the searcher
 * comes from a left join (one row per pair), not from a lookup per result.
 */
export async function searchUsers(actorId: string, rawQuery: string, limit = 10): Promise<SearchResult[]> {
  const query = normalizeUsername(String(rawQuery ?? ""));
  if (query.length < USERNAME_MIN || !/^[a-z0-9_.]+$/.test(query)) return [];
  if (!searchRateLimiter.hit(actorId)) throw new UserFacingError("Demasiadas búsquedas seguidas. Espera un minuto.");
  const db = getDb();
  const matches =
    query.length >= SEARCH_PREFIX_MIN ? sql`starts_with(lower(${users.username}), ${query})` : sql`lower(${users.username}) = ${query}`;
  const rows = await db
    .select({
      ...personColumns,
      friendshipId: friendships.id,
      friendshipStatus: friendships.status,
      friendshipRequesterId: friendships.requesterId,
    })
    .from(users)
    .leftJoin(
      friendships,
      or(
        and(eq(friendships.requesterId, actorId), eq(friendships.addresseeId, users.id)),
        and(eq(friendships.requesterId, users.id), eq(friendships.addresseeId, actorId)),
      ),
    )
    .where(
      and(
        ne(users.id, actorId),
        matches,
        notExists(
          db
            .select({ one: sql`1` })
            .from(userPrivacy)
            .where(and(eq(userPrivacy.userId, users.id), eq(userPrivacy.discoverable, false))),
        ),
        noBlockBetween(users.id, actorId),
        notExists(
          db
            .select({ one: sql`1` })
            .from(tntMemberLinks)
            .innerJoin(tntMembershipCache, eq(tntMembershipCache.userId, tntMemberLinks.userId))
            .where(
              and(
                eq(tntMemberLinks.userId, users.id),
                isNull(tntMemberLinks.revokedAt),
                sql`(${tntMembershipCache.summary} -> 'membership' ->> 'isCurrent') = 'false'`,
              ),
            ),
        ),
      ),
    )
    // Exact match first, then shorter usernames.
    .orderBy(sql`lower(${users.username}) = ${query} desc`, sql`length(${users.username})`, asc(users.username))
    .limit(Math.min(Math.max(limit, 1), 20));
  return rows.map(({ friendshipId, friendshipStatus, friendshipRequesterId, ...person }) => {
    const friendship =
      friendshipId && friendshipStatus && friendshipRequesterId
        ? { id: friendshipId, status: friendshipStatus, requesterId: friendshipRequesterId }
        : null;
    return { ...toCard(person), ...searchRelation(actorId, friendship) };
  });
}
