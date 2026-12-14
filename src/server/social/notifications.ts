/**
 * In-app notifications: friend requests and answers, copied routines, trainer routines,
 * "Entrenar juntos" (session invites, answers, cancellations, duos, challenges) and the gym's
 * announcements (admin campaigns, src/server/push/adminCampaigns.ts: no actor, the text is the
 * campaign's title and body). Always scoped by user. Session and challenge texts read the
 * current invite/challenge row.
 */
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, notExists, notInArray, or, sql } from "drizzle-orm";
import { cache } from "react";
import { getDb, type DbExecutor } from "@/db/client";
import {
  consistencyChallenges,
  friendships,
  notifications,
  pushCampaigns,
  routines,
  trainerProfiles,
  trainingInvites,
  userBlocks,
  users,
  type InviteStatus,
  type NotificationType,
} from "@/db/schema";
import { formatShortDate } from "@/domain/dates";
import { safePushUrl } from "@/domain/push";
import { today } from "../clock";
import { queueNotificationPush } from "../push/events";
import { UserFacingError } from "../errors";
import { customAvatarColumns, personImage } from "../users/avatars";

/**
 * Creates an in-app notification. The phone-push types (domain/socialPush.ts) also queue a push,
 * sent after the request from the committed row (src/server/push/events.ts): a rolled-back
 * transaction pushes nothing.
 */
export async function createNotification(
  db: DbExecutor,
  input: { userId: string; type: NotificationType; actorUserId: string; entityId?: string | null },
): Promise<void> {
  const [row] = await db
    .insert(notifications)
    .values({ ...input, entityId: input.entityId ?? null })
    .returning({ id: notifications.id });
  if (row) queueNotificationPush(row.id, input.type);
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
  /** Bold first line (announcements: the campaign title); null for the other types. */
  headline: string | null;
  /** Spanish sentence for the list. */
  text: string;
  /** Where tapping it leads. */
  href: string;
}

/** Current state of the request behind a "friend_request" notification, for its recipient. */
type RequestState = "pending" | "accepted" | "other";

/** What the notification text needs from the row it points at (null when it is gone). */
interface NotificationContext {
  request: RequestState;
  /** The invite behind session_* / duo_completed; `time` is `HH:MM`, `open` = still pending and not expired. */
  session: { date: string; time: string; open: boolean } | null;
  /** Weeks of the challenge behind challenge_*. */
  challengeWeeks: number | null;
  /** trainer_routine: the routine adjusts the person's current one ("ajustó tu rutina"). */
  adjustedRoutine?: boolean;
  /** announcement: the campaign behind it (null when it is gone). */
  announcement?: { title: string; body: string; url: string } | null;
}

const SESSION_TYPES: NotificationType[] = ["session_invite", "session_accepted", "session_cancelled", "session_declined", "duo_completed"];
const CHALLENGE_TYPES: NotificationType[] = ["challenge_invite", "challenge_accepted"];

function describe(
  type: NotificationType,
  actorName: string | null,
  actorUsername: string | null,
  { request, session, challengeWeeks, adjustedRoutine = false, announcement = null }: NotificationContext,
): { headline: string | null; text: string; href: string } {
  if (type === "announcement") {
    return announcement
      ? { headline: announcement.title, text: announcement.body, href: safePushUrl(announcement.url) }
      : { headline: null, text: "Aviso del gimnasio.", href: "/" };
  }
  return { headline: null, ...describeActivity(type, actorName, actorUsername, { request, session, challengeWeeks, adjustedRoutine }) };
}

/** The text of the person-to-person notifications. */
function describeActivity(
  type: Exclude<NotificationType, "announcement">,
  actorName: string | null,
  actorUsername: string | null,
  { request, session, challengeWeeks, adjustedRoutine = false }: NotificationContext,
): { text: string; href: string } {
  const sessions = "/juntos#sesiones";
  const challenges = "/juntos#retos";
  const on = session ? ` el ${formatShortDate(session.date)}` : "";
  const at = session ? ` a las ${session.time}` : "";
  const profile = actorUsername ? `/amigos/${actorUsername}` : "/amigos";
  const who = actorName ?? (actorUsername ? `@${actorUsername}` : "Alguien");
  switch (type) {
    case "friend_request":
      // Only a request still waiting for an answer leads to Solicitudes.
      if (request === "pending") return { text: `${who} te ha enviado una solicitud de amistad.`, href: "/amigos?tab=solicitudes" };
      if (request === "accepted") return { text: `Tú y ${who} ahora son amigos.`, href: profile };
      return { text: `${who} te envió una solicitud de amistad.`, href: profile };
    case "friend_accepted":
      return { text: `${who} ha aceptado tu solicitud de amistad.`, href: profile };
    case "routine_copied":
      return { text: `${who} ha copiado tu rutina.`, href: profile };
    case "trainer_routine":
      // Never carries membership data (code, QR): only who prepared the routine.
      return {
        text: `Tu entrenador${actorName ? ` ${actorName}` : ""} ${adjustedRoutine ? "ajustó tu rutina" : "te preparó una rutina"}.`,
        href: "/rutina#propuestas",
      };
    case "session_invite":
      if (session?.open) return { text: `${who} te invita a entrenar${on}${at}.`, href: sessions };
      return { text: `${who} te invitó a entrenar${on}.`, href: sessions };
    case "session_accepted":
      return { text: `${who} se apunta a entrenar contigo${on}${at}.`, href: sessions };
    case "session_cancelled":
      return { text: session ? `${who} canceló el entreno del ${formatShortDate(session.date)}.` : `${who} canceló un entreno.`, href: sessions };
    case "session_declined":
      return { text: session ? `${who} no puede esta vez (entreno del ${formatShortDate(session.date)}).` : `${who} no puede esta vez.`, href: sessions };
    case "duo_completed":
      // No bonus claim: the weekly cap may have left this duo without XP.
      return { text: `Tú y ${who} entrenaron juntos${on}.`, href: sessions };
    case "challenge_invite":
      return {
        text: challengeWeeks ? `${who} te reta a cumplir tu plan ${challengeWeeks} semanas seguidas.` : `${who} te retó a cumplir tu plan.`,
        href: challenges,
      };
    case "challenge_accepted":
      return { text: `${who} aceptó tu reto. Empieza el lunes.`, href: challenges };
  }
}

/** Read notifications older than this are deleted when the list is opened. */
export const NOTIFICATION_RETENTION_DAYS = 90;
/** Newest notifications kept per person; older read ones are deleted when the list is opened. */
export const NOTIFICATION_KEEP_LATEST = 100;

/**
 * Deletes the user's read notifications that are older than NOTIFICATION_RETENTION_DAYS or
 * outside their newest NOTIFICATION_KEEP_LATEST. Unread ones are always kept. One indexed
 * statement, run when the list is opened (no background job).
 */
export async function pruneNotifications(userId: string, now: Date = new Date(), db: DbExecutor = getDb()): Promise<void> {
  const cutoff = new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * 86_400_000);
  const newest = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(NOTIFICATION_KEEP_LATEST);
  await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        isNotNull(notifications.readAt),
        or(lt(notifications.createdAt, cutoff), notInArray(notifications.id, newest)),
      ),
    );
}

export async function listNotifications(userId: string, limit = NOTIFICATION_KEEP_LATEST): Promise<NotificationView[]> {
  await pruneNotifications(userId);
  const rows = await getDb()
    .select({
      id: notifications.id,
      type: notifications.type,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
      username: users.username,
      name: users.name,
      image: users.image,
      ...customAvatarColumns,
      trainerDisplayName: trainerProfiles.displayName,
      requestStatus: friendships.status,
      requestAddresseeId: friendships.addresseeId,
      sessionDate: trainingInvites.sessionDate,
      sessionTime: trainingInvites.sessionTime,
      sessionStatus: trainingInvites.status,
      challengeWeeks: consistencyChallenges.weeks,
      adjustsRoutineId: routines.adjustsRoutineId,
      campaignTitle: pushCampaigns.title,
      campaignBody: pushCampaigns.body,
      campaignUrl: pushCampaigns.url,
    })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.actorUserId))
    // Trainers appear under their gym display name (as on the proposal cards), not their Google name.
    .leftJoin(trainerProfiles, and(eq(notifications.type, "trainer_routine"), eq(trainerProfiles.userId, notifications.actorUserId)))
    .leftJoin(friendships, and(eq(notifications.type, "friend_request"), eq(friendships.id, notifications.entityId)))
    // The proposal behind a trainer_routine (only to tell "ajustó tu rutina" from "te preparó una rutina").
    .leftJoin(routines, and(eq(notifications.type, "trainer_routine"), eq(routines.id, notifications.entityId), eq(routines.userId, notifications.userId)))
    .leftJoin(trainingInvites, and(inArray(notifications.type, SESSION_TYPES), eq(trainingInvites.id, notifications.entityId)))
    .leftJoin(consistencyChallenges, and(inArray(notifications.type, CHALLENGE_TYPES), eq(consistencyChallenges.id, notifications.entityId)))
    .leftJoin(pushCampaigns, and(eq(notifications.type, "announcement"), eq(pushCampaigns.id, notifications.entityId)))
    .where(and(eq(notifications.userId, userId), actorNotBlocked))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  const todayStr = today();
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
      actor: r.username || name ? { username: r.username, name, image: personImage(r) } : null,
      ...describe(r.type, name, r.username, {
        request,
        session: r.sessionDate && r.sessionTime ? sessionContext(r.sessionDate, r.sessionTime, r.sessionStatus, todayStr) : null,
        challengeWeeks: r.challengeWeeks ?? null,
        adjustedRoutine: r.adjustsRoutineId !== null,
        announcement:
          r.campaignTitle !== null && r.campaignBody !== null ? { title: r.campaignTitle, body: r.campaignBody, url: r.campaignUrl ?? "/" } : null,
      }),
    };
  });
}

function sessionContext(date: string, time: string, status: InviteStatus | null, todayStr: string): NotificationContext["session"] {
  return { date, time: time.slice(0, 5), open: status === "pending" && date >= todayStr };
}

/** Memoised per page render (React cache()): Hoy and Perfil pass it to TabTopBar, the other tabs share it through TabTopBar's preload. */
export const countUnreadNotifications = cache(async (userId: string): Promise<number> => {
  const [row] = await getDb()
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), actorNotBlocked));
  return row?.n ?? 0;
});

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

/** Marks as read the user's unread `type` notifications about `entityId` (an answered request or invite). */
export async function markEntityNotificationsRead(db: DbExecutor, userId: string, type: NotificationType, entityId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.entityId, entityId),
        eq(notifications.type, type),
        isNull(notifications.readAt),
      ),
    );
}

/** Deletes everyone's `types` notifications about `entityId` (a cancelled invite or challenge). */
export async function deleteEntityNotifications(db: DbExecutor, types: NotificationType[], entityId: string): Promise<void> {
  if (!types.length) return;
  await db.delete(notifications).where(and(eq(notifications.entityId, entityId), inArray(notifications.type, types)));
}

/** Marks as read the request notifications of a friendship the user just answered. */
export async function markRequestNotificationsRead(db: DbExecutor, userId: string, friendshipId: string): Promise<void> {
  await markEntityNotificationsRead(db, userId, "friend_request", friendshipId);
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
