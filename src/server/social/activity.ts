/**
 * "Amigos que entrenan hoy" on Hoy: friends with a training day today, a workout logged
 * today, or a session agreed with the viewer today.
 */
import { and, eq, inArray, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { trainingInvites, users } from "@/db/schema";
import { isoDayOfWeek } from "@/domain/dates";
import { decideProfileAccess } from "@/domain/privacy";
import { today } from "../clock";
import { getActiveRoutineRow } from "../routines/repository";
import { listFriendIds } from "./access";
import { getPrivacySettingsMap } from "./privacy";
import { trainedOn } from "./profile";
import type { PersonCard } from "./friends";
import { customAvatarColumns, personImage } from "../users/avatars";

/** Server-only (keeps `userId`): rendered by a server component, never sent to the client. */
export interface FriendTrainingToday extends PersonCard {
  /**
   * Logged a workout today. Shown when they share workouts, or when they accepted a session
   * with the viewer today: accepting is consent to show that one yes/no fact.
   */
  trained: boolean;
  /** Title of today's routine day (only when they share their routine). */
  dayTitle: string | null;
  /** Local `HH:MM` of today's accepted session with the viewer, if any. */
  sessionTime: string | null;
}

export async function getFriendsTrainingToday(userId: string, date: string = today(), limit = 8): Promise<FriendTrainingToday[]> {
  const db = getDb();
  const friendIds = await listFriendIds(userId, db);
  if (!friendIds.length) return [];
  const [settings, sessions] = await Promise.all([
    getPrivacySettingsMap(friendIds, db),
    db
      .select({ inviterId: trainingInvites.inviterId, inviteeId: trainingInvites.inviteeId, sessionTime: trainingInvites.sessionTime })
      .from(trainingInvites)
      .where(
        and(
          or(
            and(eq(trainingInvites.inviterId, userId), inArray(trainingInvites.inviteeId, friendIds)),
            and(eq(trainingInvites.inviteeId, userId), inArray(trainingInvites.inviterId, friendIds)),
          ),
          eq(trainingInvites.status, "accepted"),
          eq(trainingInvites.sessionDate, date),
        ),
      ),
  ]);
  // At most one live session per pair and date (unique index), so one time per partner.
  const sessionTimes = new Map(
    sessions.map((s) => [s.inviterId === userId ? s.inviteeId : s.inviterId, s.sessionTime.slice(0, 5)] as const),
  );
  // listFriendIds returns only accepted friendships with no block in either direction,
  // which is exactly the "friends" relation of relationBetween (access.ts).
  const access = new Map(friendIds.map((id) => [id, decideProfileAccess("friends", settings.get(id)!)]));
  // Consent rule: a session partner's "trained today" is shown even without shareWorkouts.
  const trainedVisible = friendIds.filter((id) => access.get(id)!.workouts || sessionTimes.has(id));
  const sharingRoutine = friendIds.filter((id) => access.get(id)!.routine);

  const [trained, routines, people] = await Promise.all([
    trainedOn(db, trainedVisible, date),
    Promise.all(sharingRoutine.map(async (id) => [id, await getActiveRoutineRow(db, id)] as const)),
    db
      .select({ userId: users.id, username: users.username, name: users.name, image: users.image, ...customAvatarColumns })
      .from(users)
      .where(inArray(users.id, friendIds)),
  ]);
  const dow = isoDayOfWeek(date);
  const dayTitles = new Map<string, string>();
  for (const [id, routine] of routines) {
    const day = routine?.days.find((d) => d.dayOfWeek === dow);
    if (day) dayTitles.set(id, day.title);
  }

  return people
    .filter((p) => trained.has(p.userId) || dayTitles.has(p.userId) || sessionTimes.has(p.userId))
    .map((p) => ({
      userId: p.userId,
      username: p.username ?? "",
      name: p.name,
      image: personImage(p),
      trained: trained.has(p.userId),
      dayTitle: dayTitles.get(p.userId) ?? null,
      sessionTime: sessionTimes.get(p.userId) ?? null,
    }))
    // Session partners first (never cut by the limit), then who already trained.
    .sort(
      (a, b) =>
        Number(b.sessionTime !== null) - Number(a.sessionTime !== null) ||
        Number(b.trained) - Number(a.trained) ||
        a.username.localeCompare(b.username),
    )
    .slice(0, limit);
}
