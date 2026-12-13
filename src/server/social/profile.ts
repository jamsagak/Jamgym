/**
 * A person's profile as another user sees it (/amigos/<username>). Every section is
 * read ONLY when getViewerAccess allows it, and only the fields listed here are ever
 * returned: never the athlete profile (body fat, injuries, sex, birth year, notes),
 * watch metrics, or chat.
 */
import { and, count, desc, eq, inArray, max, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { achievements, cardioLogs, exercises, strengthSets, users, workouts } from "@/db/schema";
import type { AchievementCategory, AchievementLog } from "@/domain/achievementLog";
import { addDays, DAY_NAMES_ES } from "@/domain/dates";
import { achievementVisible, hiddenFromViewer, type ProfileAccess, type Relation } from "@/domain/privacy";
import type { LevelProgress } from "@/domain/xp";
import { today } from "../clock";
import { listWeightLogs } from "../body/repository";
import { getAchievementLog, getPlayerLevel, getTrainingStreak, isRecordCode } from "../gamification/service";
import { getActiveRoutineRow } from "../routines/repository";
import { getFriendshipBetween, getViewerAccess } from "./access";
import { findUserIdByUsername } from "./usernames";
import type { PersonCard } from "./friends";
import { customAvatarColumns, personImage } from "../users/avatars";

export interface FriendRoutineView {
  name: string;
  days: {
    dayOfWeek: number;
    dayName: string;
    title: string;
    exercises: { name: string; sets: number; repMin: number; repMax: number; custom: boolean }[];
  }[];
}

export interface FriendWorkoutSummary {
  id: string;
  date: string;
  title: string;
  exercises: number;
  prs: number;
}

export interface FriendProfileView {
  person: PersonCard;
  relation: Relation;
  access: ProfileAccess;
  /** Pending request between both (to accept / cancel from the profile). */
  requestId: string | null;
  stats: { level: LevelProgress; streak: number; memberSince: string } | null;
  achievements: { total: number; recent: { id: string; code: string; title: string; xp: number; unlockedAt: Date }[] } | null;
  workouts: { recent: FriendWorkoutSummary[]; topPrs: { exerciseName: string; weightKg: number }[] } | null;
  /** null with access = no active routine. */
  routine: FriendRoutineView | null;
  /** Only with the explicit body opt-in: weigh-ins of the last 90 days (at most 30 points). */
  bodyWeight: { points: { date: string; weightKg: number }[]; changeKg: number | null } | null;
}

async function personCard(db: DbExecutor, userId: string): Promise<PersonCard | null> {
  const [row] = await db
    .select({ userId: users.id, username: users.username, name: users.name, image: users.image, ...customAvatarColumns })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row ? { userId: row.userId, username: row.username ?? "", name: row.name, image: personImage(row) } : null;
}

/** The active routine without any weights (routines only hold sets and rep ranges). */
export async function getFriendRoutine(db: DbExecutor, ownerId: string): Promise<FriendRoutineView | null> {
  const routine = await getActiveRoutineRow(db, ownerId);
  if (!routine) return null;
  const ids = [...new Set(routine.days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))];
  const rows = ids.length
    ? await db
        .select({ id: exercises.id, name: exercises.name, ownerUserId: exercises.ownerUserId })
        .from(exercises)
        .where(inArray(exercises.id, ids))
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    name: routine.name,
    days: [...routine.days]
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
      .map((d) => ({
        dayOfWeek: d.dayOfWeek,
        dayName: DAY_NAMES_ES[d.dayOfWeek] ?? "",
        title: d.title,
        exercises: d.exercises.map((e) => ({
          name: byId.get(e.exerciseId)?.name ?? "Ejercicio eliminado",
          sets: e.sets,
          repMin: e.repMin,
          repMax: e.repMax,
          custom: !!byId.get(e.exerciseId)?.ownerUserId,
        })),
      })),
  };
}

export async function recentWorkouts(db: DbExecutor, ownerId: string, limit: number): Promise<FriendWorkoutSummary[]> {
  const rows = await db
    .select({ id: workouts.id, date: workouts.performedOn, title: workouts.title })
    .from(workouts)
    .where(eq(workouts.userId, ownerId))
    .orderBy(desc(workouts.performedOn), desc(workouts.createdAt))
    .limit(limit);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [strength, cardio, prs] = await Promise.all([
    db
      .select({ workoutId: strengthSets.workoutId, n: sql<number>`count(distinct ${strengthSets.exerciseId})::int` })
      .from(strengthSets)
      .where(inArray(strengthSets.workoutId, ids))
      .groupBy(strengthSets.workoutId),
    db
      .select({ workoutId: cardioLogs.workoutId, n: sql<number>`count(distinct ${cardioLogs.exerciseId})::int` })
      .from(cardioLogs)
      .where(inArray(cardioLogs.workoutId, ids))
      .groupBy(cardioLogs.workoutId),
    db
      .select({ workoutId: achievements.workoutId, n: count() })
      .from(achievements)
      .where(and(eq(achievements.userId, ownerId), inArray(achievements.workoutId, ids), isRecordCode))
      .groupBy(achievements.workoutId),
  ]);
  const countOf = (list: { workoutId: string | null; n: number }[], id: string) => list.find((r) => r.workoutId === id)?.n ?? 0;
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    title: r.title || "Entrenamiento",
    exercises: countOf(strength, r.id) + countOf(cardio, r.id),
    prs: countOf(prs, r.id),
  }));
}

/** Heaviest set per exercise (top 5). */
export async function topPrs(db: DbExecutor, ownerId: string): Promise<{ exerciseName: string; weightKg: number }[]> {
  const rows = await db
    .select({ exerciseName: exercises.name, weightKg: max(strengthSets.weightKg).mapWith(Number) })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
    .where(and(eq(workouts.userId, ownerId), sql`${strengthSets.weightKg} > 0`))
    .groupBy(exercises.id, exercises.name)
    .orderBy(desc(max(strengthSets.weightKg)))
    .limit(5);
  return rows.map((r) => ({ exerciseName: r.exerciseName, weightKg: r.weightKg ?? 0 }));
}

export async function weightTrend(db: DbExecutor, ownerId: string): Promise<NonNullable<FriendProfileView["bodyWeight"]>> {
  const logs = await listWeightLogs(db, ownerId, addDays(today(), -90));
  // One point per day (the last weigh-in), at most 30 points.
  const byDay = new Map<string, number>();
  for (const l of logs) byDay.set(l.measuredOn, l.weightKg);
  let points = [...byDay].map(([date, weightKg]) => ({ date, weightKg }));
  if (points.length > 30) {
    const step = points.length / 30;
    points = Array.from({ length: 30 }, (_, i) => points[Math.min(points.length - 1, Math.round(i * step))]!);
    const last = [...byDay].at(-1)!;
    points[points.length - 1] = { date: last[0], weightKg: last[1] };
  }
  const changeKg = points.length >= 2 ? Math.round((points.at(-1)!.weightKg - points[0]!.weightKg) * 10) / 10 : null;
  return { points, changeKg };
}

/** The profile of `username` as `viewerId` may see it, or null (unknown, or they blocked the viewer). */
export async function getFriendProfile(
  viewerId: string,
  username: string,
  options: { viaInvite?: boolean } = {},
): Promise<FriendProfileView | null> {
  const db = getDb();
  const targetId = await findUserIdByUsername(username, db);
  if (!targetId) return null;
  const { relation, access, settings } = await getViewerAccess(viewerId, targetId, db);
  if (!access.found) return null;
  // Hidden from search ("Aparecer en la búsqueda" off): strangers only reach them through
  // their invite link (viaInvite), never by typing their username in the URL.
  if (hiddenFromViewer(relation, settings) && !options.viaInvite) return null;
  const person = await personCard(db, targetId);
  if (!person) return null;

  const request =
    relation === "request_sent" || relation === "request_received" ? await getFriendshipBetween(db, viewerId, targetId) : null;

  const [stats, achievementData, workoutData, routine, bodyWeight] = await Promise.all([
    access.stats
      ? Promise.all([
          getPlayerLevel(targetId, db),
          getTrainingStreak(targetId, today(), db),
          db.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, targetId)).limit(1),
        ]).then(([level, streak, [row]]) => ({ level, streak, memberSince: today(row?.createdAt ?? new Date()) }))
      : null,
    access.achievements
      ? getAchievementLog(targetId, { limit: 5, include: (code) => achievementVisible(code, access) }, db).then((log) => ({
          total: log.total,
          recent: log.months.flatMap((m) => m.items).map(({ id, code, title, xp, unlockedAt }) => ({ id, code, title, xp, unlockedAt })),
        }))
      : null,
    access.workouts
      ? Promise.all([recentWorkouts(db, targetId, 5), topPrs(db, targetId)]).then(([recent, prs]) => ({ recent, topPrs: prs }))
      : null,
    access.routine ? getFriendRoutine(db, targetId) : null,
    access.bodyWeightTrend ? weightTrend(db, targetId) : null,
  ]);

  return {
    person,
    relation,
    access,
    requestId: request?.status === "pending" ? request.id : null,
    stats,
    achievements: achievementData,
    workouts: workoutData,
    routine,
    bodyWeight,
  };
}

/** A friend's full achievement list (filtered by their privacy settings), or null when not visible. */
export async function getFriendAchievementLog(
  viewerId: string,
  username: string,
  options: { category?: AchievementCategory | null; limit?: number } = {},
): Promise<{ person: PersonCard; log: AchievementLog } | null> {
  const db = getDb();
  const targetId = await findUserIdByUsername(username, db);
  if (!targetId) return null;
  const { access } = await getViewerAccess(viewerId, targetId, db);
  if (!access.found || !access.achievements) return null;
  const person = await personCard(db, targetId);
  if (!person) return null;
  const log = await getAchievementLog(targetId, { ...options, include: (code) => achievementVisible(code, access) }, db);
  return { person, log };
}

/** Users (of `userIds`) who logged a workout on `date`. */
export async function trainedOn(db: DbExecutor, userIds: string[], date: string): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await db
    .selectDistinct({ userId: workouts.userId })
    .from(workouts)
    .where(and(inArray(workouts.userId, userIds), eq(workouts.performedOn, date)));
  return new Set(rows.map((r) => r.userId));
}
