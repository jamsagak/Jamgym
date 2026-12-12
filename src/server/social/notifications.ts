/** In-app notifications (friend requests, accepted requests, copied routines). Always scoped by user. */
import { and, count, desc, eq, inArray, isNull, notExists, or, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { friendships, notifications, userBlocks, users, type NotificationType } from "@/db/schema";
import { UserFacingError } from "../errors";

export async function createNotification(
  db: DbExecutor,
  input: { userId: string; type: NotificationType; actorUserId: string; entityId?: string | null },
): Promise<void> {
  await db.insert(notifications).values({ ...input, entityId: input.entityId ?? null });
}

/** Hides notifications whose actor is blocked by, or blocking, the recipient. */
const actorNotBlocked = notExists(
  sql`(select 1 from ${userBlocks} where (${userBlocks.blockerId} = ${notifications.userId} and ${userBlocks.blockedId} = ${notifications.actorUserId}) or (${userBlocks.blockerId} = ${notifications.actorUserId} and ${userBlocks.blockedId} = ${notifications.userId}))`,
);

export interface NotificationView {
  id: string;
  type: NotificationType;
  read: boolean;
  createdAt: Date;
  actor: { username: string | null; name: string | null; image: string | null } | null;
  /** Spanish sentence for the list. */
  text: string;
  /** Where tapping it leads. */
  href: string;
}

/** Current state of the request behind a "friend_request" notification, for its recipient. */
type RequestState = "pending" | "accepted" | "other";

function describe(
  type: NotificationType,
  actorName: string,
  actorUsername: string | null,
  request: RequestState,
): { text: string; href: string } {
  const profile = actorUsername ? `/amigos/${actorUsername}` : "/amigos";
  switch (type) {
    case "friend_request":
      // Only a request still waiting for an answer leads to Solicitudes.
      if (request === "pending") return { text: `${actorName} te ha enviado una solicitud de amistad.`, href: "/amigos?tab=solicitudes" };
      if (request === "accepted") return { text: `Tú y ${actorName} ahora sois amigos.`, href: profile };
      return { text: `${actorName} te envió una solicitud de amistad.`, href: profile };
    case "friend_accepted":
      return { text: `${actorName} ha aceptado tu solicitud de amistad.`, href: profile };
    case "routine_copied":
      return { text: `${actorName} ha copiado tu rutina.`, href: profile };
  }
}

export async function listNotifications(userId: string, limit = 50): Promise<NotificationView[]> {
  const rows = await getDb()
    .select({
      id: notifications.id,
      type: notifications.type,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
      username: users.username,
      name: users.name,
      image: users.image,
      requestStatus: friendships.status,
      requestAddresseeId: friendships.addresseeId,
    })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.actorUserId))
    .leftJoin(friendships, and(eq(notifications.type, "friend_request"), eq(friendships.id, notifications.entityId)))
    .where(and(eq(notifications.userId, userId), actorNotBlocked))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  return rows.map((r) => {
    const actorName = r.name || (r.username ? `@${r.username}` : "Alguien");
    const request: RequestState =
      r.requestStatus === "accepted"
        ? "accepted"
        : r.requestStatus === "pending" && r.requestAddresseeId === userId
          ? "pending"
          : "other";
    return {
      id: r.id,
      type: r.type,
      read: r.readAt !== null,
      createdAt: r.createdAt,
      actor: r.username || r.name ? { username: r.username, name: r.name, image: r.image } : null,
      ...describe(r.type, actorName, r.username, request),
    };
  });
}

export async function countUnreadNotifications(userId: string): Promise<number> {
  const [row] = await getDb()
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), actorNotBlocked));
  return row?.n ?? 0;
}

/** Marks one of the user's notifications as read (another user's id is "not found"). */
export async function markNotificationRead(userId: string, notificationId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(String(notificationId))) throw new UserFacingError("Notificación no encontrada.");
  const updated = await getDb()
    .update(notifications)
    .set({ readAt: sql`coalesce(${notifications.readAt}, now())` })
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
    .returning({ id: notifications.id });
  if (!updated.length) throw new UserFacingError("Notificación no encontrada.");
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  await getDb()
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}

/** Marks as read the request notifications of a friendship the user just answered. */
export async function markRequestNotificationsRead(db: DbExecutor, userId: string, friendshipId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.entityId, friendshipId),
        eq(notifications.type, "friend_request"),
        isNull(notifications.readAt),
      ),
    );
}

/** Deletes every notification between two people (blocking, cancelled requests). */
export async function deleteNotificationsBetween(
  db: DbExecutor,
  a: string,
  b: string,
  types?: NotificationType[],
): Promise<void> {
  await db
    .delete(notifications)
    .where(
      and(
        or(
          and(eq(notifications.userId, a), eq(notifications.actorUserId, b)),
          and(eq(notifications.userId, b), eq(notifications.actorUserId, a)),
        ),
        types ? inArray(notifications.type, types) : undefined,
      ),
    );
}
