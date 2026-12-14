/**
 * Event pushes (kind "social"): when an in-app notification of a PUSH_NOTIFICATION_TYPES type
 * is created (src/server/social/notifications.ts createNotification), the same news goes to the
 * person's phone. Fire-and-forget and after the fact: the notification is usually created inside
 * a transaction, so the push is queued with Next's after() (once the response is done, i.e. the
 * transaction is over) and then reads the COMMITTED row again. A rolled-back, deleted or already
 * read notification, or one whose actor is blocked, pushes nothing. Text comes from
 * domain/socialPush.ts (display names, session date/time, challenge weeks only).
 */
import { after } from "next/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { consistencyChallenges, notifications, routines, trainerProfiles, trainingInvites, userBlocks, users } from "@/db/schema";
import { isPushNotificationType, socialPushMessage } from "@/domain/socialPush";
import { isPushConfigured } from "./config";
import { getPushSender } from "./sender";
import { sendToUser, type PushDeps, type PushOutcome } from "./service";

/** Delay of the fallback (outside a request: scripts) so the creating transaction can commit. */
const FALLBACK_DELAY_MS = 2_000;

type Defer = (task: () => Promise<void>) => void;

const defaultDefer: Defer = (task) => {
  const run = () => task().catch(() => console.error("[push] event push failed"));
  try {
    after(run);
  } catch {
    // Outside a request scope (scripts, tests): a timer that never keeps the process alive.
    setTimeout(() => void run(), FALLBACK_DELAY_MS).unref?.();
  }
};

let defer: Defer = defaultDefer;

/** Tests only: run queued event pushes through `fn` (undefined restores after()). */
export function setEventPushDeferForTests(fn: Defer | undefined): void {
  defer = fn ?? defaultDefer;
}

/**
 * Queues the phone push of a just-created notification. Does nothing when push is off or the
 * type does not go to the phone. Never throws.
 */
export function queueNotificationPush(notificationId: string, type: string): void {
  if (!isPushNotificationType(type)) return;
  if (!isPushConfigured() && !getPushSender()) return;
  try {
    defer(async () => {
      await deliverNotificationPush(notificationId);
    });
  } catch {
    // Never break the action that created the notification.
  }
}

/** Sends the push of notification `notificationId` if it still exists, is unread and its actor is not blocked. */
export async function deliverNotificationPush(notificationId: string, deps: PushDeps = {}): Promise<PushOutcome | null> {
  const db = deps.db ?? getDb();
  const [row] = await db
    .select({
      userId: notifications.userId,
      type: notifications.type,
      actorName: users.name,
      actorUsername: users.username,
      trainerDisplayName: trainerProfiles.displayName,
      sessionDate: trainingInvites.sessionDate,
      sessionTime: trainingInvites.sessionTime,
      challengeWeeks: consistencyChallenges.weeks,
      adjustsRoutineId: routines.adjustsRoutineId,
    })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.actorUserId))
    .leftJoin(trainerProfiles, and(eq(notifications.type, "trainer_routine"), eq(trainerProfiles.userId, notifications.actorUserId)))
    .leftJoin(routines, and(eq(notifications.type, "trainer_routine"), eq(routines.id, notifications.entityId), eq(routines.userId, notifications.userId)))
    .leftJoin(trainingInvites, and(eq(notifications.type, "session_invite"), eq(trainingInvites.id, notifications.entityId)))
    .leftJoin(consistencyChallenges, and(eq(notifications.type, "challenge_invite"), eq(consistencyChallenges.id, notifications.entityId)))
    .where(
      and(
        eq(notifications.id, notificationId),
        isNull(notifications.readAt),
        sql`not exists (select 1 from ${userBlocks} where (${userBlocks.blockerId} = ${notifications.userId} and ${userBlocks.blockedId} = ${notifications.actorUserId}) or (${userBlocks.blockerId} = ${notifications.actorUserId} and ${userBlocks.blockedId} = ${notifications.userId}))`,
      ),
    )
    .limit(1);
  if (!row || !isPushNotificationType(row.type)) return null;
  const trainer = row.type === "trainer_routine";
  const message = socialPushMessage(row.type, {
    notificationId,
    actorName: (trainer ? row.trainerDisplayName || row.actorName : row.actorName) ?? null,
    actorUsername: row.actorUsername,
    session: row.sessionDate && row.sessionTime ? { date: row.sessionDate, time: row.sessionTime } : null,
    challengeWeeks: row.challengeWeeks ?? null,
    adjustedRoutine: row.adjustsRoutineId !== null && row.adjustsRoutineId !== undefined,
  });
  return sendToUser(row.userId, message, { ...deps, db });
}
