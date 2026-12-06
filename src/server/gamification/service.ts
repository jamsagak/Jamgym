import { and, between, count, desc, eq, like, or, sum } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { achievements, workouts, type AchievementRow } from "@/db/schema";
import type { AchievementCandidate } from "@/domain/achievements";
import { isoWeekKey, isoWeekRange, isoDayOfWeek } from "@/domain/dates";
import { computeWeeklyMissions, type Mission } from "@/domain/missions";
import { trainingStreak } from "@/domain/streak";
import { MUSCLE_GROUP_LABELS, MUSCLE_GROUPS, type MuscleGroup } from "@/domain/types";
import { accumulateSkillXp, levelProgress, totalXp, type LevelProgress, type SkillXp } from "@/domain/xp";
import { today } from "../clock";
import { getActiveRoutineRow } from "../routines/repository";
import { getProfileRow } from "../athlete/repository";
import {
  countCardioBetween,
  getExerciseIdsLoggedOn,
  getTrainedDatesBetween,
  getXpEntries,
} from "../workouts/repository";

export interface UnlockedAchievement {
  code: string;
  title: string;
  description: string;
  xp: number;
}

export async function getSkillXp(db: DbExecutor = getDb()): Promise<SkillXp> {
  const entries = await getXpEntries(db);
  return accumulateSkillXp(entries.strength, entries.cardio);
}

export interface Skill extends LevelProgress {
  muscleGroup: MuscleGroup;
  label: string;
}

export async function getSkills(db: DbExecutor = getDb()): Promise<Skill[]> {
  const xp = await getSkillXp(db);
  return MUSCLE_GROUPS.map((m) => ({ muscleGroup: m, label: MUSCLE_GROUP_LABELS[m], ...levelProgress(xp[m]) }));
}

/** Player level: all skill XP plus bonus XP from achievements. */
export async function getPlayerLevel(db: DbExecutor = getDb()): Promise<LevelProgress> {
  const skills = await getSkillXp(db);
  const [bonus] = await db.select({ xp: sum(achievements.xp).mapWith(Number) }).from(achievements);
  return levelProgress(totalXp(skills) + (bonus?.xp ?? 0));
}

export async function listAchievements(limit?: number, db: DbExecutor = getDb()): Promise<AchievementRow[]> {
  const query = db.select().from(achievements).orderBy(desc(achievements.unlockedAt), desc(achievements.code));
  return limit ? query.limit(limit) : query;
}

export async function listRecentRecords(limit: number, db: DbExecutor = getDb()): Promise<AchievementRow[]> {
  return db
    .select()
    .from(achievements)
    .where(or(like(achievements.code, "pr_weight:%"), like(achievements.code, "pr_e1rm:%"), like(achievements.code, "pr_cardio%")))
    .orderBy(desc(achievements.unlockedAt))
    .limit(limit);
}

/** Inserts candidates idempotently; returns only the ones unlocked right now. */
export async function awardAchievements(
  db: DbExecutor,
  candidates: AchievementCandidate[],
  workoutId: string | null,
): Promise<UnlockedAchievement[]> {
  if (candidates.length === 0) return [];
  const inserted = await db
    .insert(achievements)
    .values(candidates.map((c) => ({ ...c, workoutId })))
    .onConflictDoNothing({ target: achievements.code })
    .returning({
      code: achievements.code,
      title: achievements.title,
      description: achievements.description,
      xp: achievements.xp,
    });
  return inserted;
}

async function countPrsBetween(db: DbExecutor, start: string, end: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(achievements)
    .innerJoin(workouts, eq(workouts.id, achievements.workoutId))
    .where(and(like(achievements.code, "pr_%"), between(workouts.performedOn, start, end)));
  return row?.n ?? 0;
}

export interface WeeklyMissions {
  weekKey: string;
  missions: Mission[];
}

/** Missions of the ISO week containing `date` (defaults to today). */
export async function getWeeklyMissions(date: string = today(), db: DbExecutor = getDb()): Promise<WeeklyMissions> {
  const { start, end } = isoWeekRange(date);
  const [profile, routine, trainedDates, prs, cardio, loggedToday] = await Promise.all([
    getProfileRow(db),
    getActiveRoutineRow(db),
    getTrainedDatesBetween(db, start, end),
    countPrsBetween(db, start, end),
    countCardioBetween(db, start, end),
    getExerciseIdsLoggedOn(db, date),
  ]);
  const todayDay = routine?.days.find((d) => d.dayOfWeek === isoDayOfWeek(date));
  return {
    weekKey: isoWeekKey(date),
    missions: computeWeeklyMissions({
      daysPerWeek: profile?.daysPerWeek ?? null,
      trainedDates,
      prsThisWeek: prs,
      cardioSessionsThisWeek: cardio,
      todayRoutineExerciseIds: todayDay?.exercises.map((e) => e.exerciseId) ?? [],
      todayLoggedExerciseIds: loggedToday,
    }),
  };
}

/**
 * Current streak of scheduled training days completed (active routine's weekdays,
 * counted since the routine was created). 0 without an active routine.
 */
export async function getTrainingStreak(date: string = today(), db: DbExecutor = getDb()): Promise<number> {
  const routine = await getActiveRoutineRow(db);
  if (!routine) return 0;
  const routineStartedOn = today(routine.createdAt);
  if (routineStartedOn > date) return 0;
  return trainingStreak({
    scheduledDays: routine.days.map((d) => d.dayOfWeek),
    trainedDates: await getTrainedDatesBetween(db, routineStartedOn, date),
    today: date,
    routineStartedOn,
  });
}
