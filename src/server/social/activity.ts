/** "Amigos que entrenan hoy" on Hoy: friends with a training day today or a workout logged today. */
import { inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { users } from "@/db/schema";
import { isoDayOfWeek } from "@/domain/dates";
import { decideProfileAccess } from "@/domain/privacy";
import { today } from "../clock";
import { getActiveRoutineRow } from "../routines/repository";
import { listFriendIds } from "./access";
import { getPrivacySettingsMap } from "./privacy";
import { trainedOn } from "./profile";
import type { PersonCard } from "./friends";

export interface FriendTrainingToday extends PersonCard {
  /** Logged a workout today (only when they share workouts). */
  trained: boolean;
  /** Title of today's routine day (only when they share their routine). */
  dayTitle: string | null;
}

export async function getFriendsTrainingToday(userId: string, date: string = today(), limit = 8): Promise<FriendTrainingToday[]> {
  const db = getDb();
  const friendIds = await listFriendIds(userId, db);
  if (!friendIds.length) return [];
  const settings = await getPrivacySettingsMap(friendIds, db);
  // listFriendIds returns only accepted friendships with no block in either direction,
  // which is exactly the "friends" relation of relationBetween (access.ts).
  const access = new Map(friendIds.map((id) => [id, decideProfileAccess("friends", settings.get(id)!)]));
  const sharingWorkouts = friendIds.filter((id) => access.get(id)!.workouts);
  const sharingRoutine = friendIds.filter((id) => access.get(id)!.routine);

  const [trained, routines, people] = await Promise.all([
    trainedOn(db, sharingWorkouts, date),
    Promise.all(sharingRoutine.map(async (id) => [id, await getActiveRoutineRow(db, id)] as const)),
    db.select({ userId: users.id, username: users.username, name: users.name, image: users.image }).from(users).where(inArray(users.id, friendIds)),
  ]);
  const dow = isoDayOfWeek(date);
  const dayTitles = new Map<string, string>();
  for (const [id, routine] of routines) {
    const day = routine?.days.find((d) => d.dayOfWeek === dow);
    if (day) dayTitles.set(id, day.title);
  }

  return people
    .filter((p) => trained.has(p.userId) || dayTitles.has(p.userId))
    .map((p) => ({
      userId: p.userId,
      username: p.username ?? "",
      name: p.name,
      image: p.image,
      trained: trained.has(p.userId),
      dayTitle: dayTitles.get(p.userId) ?? null,
    }))
    .sort((a, b) => Number(b.trained) - Number(a.trained) || a.username.localeCompare(b.username))
    .slice(0, limit);
}
