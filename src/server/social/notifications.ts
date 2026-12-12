/** In-app notifications (friend requests, accepted requests, copied routines, trainer routines). Always scoped by user. */
import { and, count, desc, eq, inArray, isNull, notExists, or, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { friendships, notifications, trainerProfiles, userBlocks, users, type NotificationType } from "@/db/schema";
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
  actorName: string | null,
  actorUsername: string | null,
  request: RequestState,
): { text: string; href: string } {
  const profile = actorUsername ? `/amigos/${actorUsername}` : "/amigos";
  const who = actorName ?? (actorUsername ? `@${actorUsername}` : "Alguien");
  switch (type) {
    case "friend_request":
      // Only a request still waiting for an answer leads to Solicitudes.
      if (request === "pending") return { text: `${who} te ha enviado una solicitud de amistad.`, href: "/amigos?tab=solicitudes" };
      if (request === "accepted") return { text: `Tú y ${who} ahora sois amigos.`, href: profile };
      return { text: `${who} te envió una solicitud de amistad.`, href: profile };
    case "friend_accepted":
      return { text: `${who} ha aceptado tu solicitud de amistad.`, href: profile };
    case "routine_copied":
      return { text: `${who} ha copiado tu rutina.`, href: profile };
    case "trainer_routine":
      // Never carries membership data (code, QR): only who prepared the routine.
      return { text: `Tu entrenador${actorName ? ` ${actorName}` : ""} te preparó una rutina.`, href: "/rutina#propuestas" };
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
      trainerDisplayName: trainerProfiles.displayName,
      requestStatus: friendships.status,
      requestAddresseeId: friendships.addresseeId,
    })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.actorUserId))
    // Trainers appear under their gym display name (as on the proposal cards), not their Google name.
    .leftJoin(trainerProfiles, and(eq(notifications.type, "trainer_routine"), eq(trainerProfiles.userId, notifications.actorUserId)))
    .leftJoin(friendships, and(eq(notifications.type, "friend_request"), eq(friendships.id, notifications.entityId)))
    .where(and(eq(notifications.userId, userId), actorNotBlocked))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  return rows.map((r) => {
    const isTrainerRoutine = r.type === "trainer_routine";
    const name = (isTrainerRoutine ? r.trainerDisplayName || r.name : r.name) || null;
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
      actor: r.username || name ? { username: r.username, name, image: r.image } : null,
      ...describe(r.type, name, r.username, request),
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

/** Marks as read the "trainer_routine" notification of a proposal the member just answered. */
export async function markRoutineProposalNotificationsRead(db: DbExecutor, userId: string, routineId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: sql`coalesce(${notifications.readAt}, now())` })
    .where(and(eq(notifications.userId, userId), eq(notifications.type, "trainer_routine"), eq(notifications.entityId, routineId)));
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
