/**
 * Year-bounded read aggregates for TNT Wrapped. Every query is scoped to one user and one
 * calendar range and aggregates in SQL: a long-term member never loads a year of sets into JS.
 * Sets and cardio logs are scoped through their workout (`workouts.user_id`), as everywhere.
 */
import { and, asc, between, count, countDistinct, desc, eq, gt, gte, isNotNull, max, or, sql, sum } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { achievements, bodyWeightLogs, cardioLogs, exercises, gymVisits, strengthSets, trainingInvites, workouts } from "@/db/schema";
import { cardioTypeOf } from "@/domain/cardio";
import { MAX_CARDIO_XP_MINUTES, MIN_CARDIO_MINUTES } from "@/domain/logRules";
import type { MuscleGroup } from "@/domain/types";
import type { WrappedLift } from "@/domain/wrapped";
import type { SkillXp } from "@/domain/xp";
import { appTimeZoneName } from "../clock";
import { isRecordCode } from "../gamification/service";
import { skillXpFromGroups } from "../workouts/repository";

export interface YearRange {
  start: string;
  end: string;
}

const ownWorkoutsIn = (userId: string, range: YearRange) => and(eq(workouts.userId, userId), between(workouts.performedOn, range.start, range.end));

/** Calendar date of a timestamptz in the app time zone (achievements carry a time, not a date). */
const appDate = (column: typeof achievements.unlockedAt) => sql`(${column} at time zone ${appTimeZoneName()}::text)::date`;

/** Whether the user logged any workout or gym visit in the range (the Hoy banner's check). */
export async function hasActivityIn(db: DbExecutor, userId: string, range: YearRange): Promise<boolean> {
  const [workout, visit] = await Promise.all([
    db
      .select({ found: sql<number>`1` })
      .from(workouts)
      .where(ownWorkoutsIn(userId, range))
      .limit(1),
    db
      .select({ found: sql<number>`1` })
      .from(gymVisits)
      .where(and(eq(gymVisits.userId, userId), between(gymVisits.visitDate, range.start, range.end)))
      .limit(1),
  ]);
  return workout.length > 0 || visit.length > 0;
}

/** Visit dates in the range, ascending (at most one per day: a year is at most 366 rows). */
export async function listVisitDatesIn(db: DbExecutor, userId: string, range: YearRange): Promise<string[]> {
  const rows = await db
    .select({ date: gymVisits.visitDate })
    .from(gymVisits)
    .where(and(eq(gymVisits.userId, userId), between(gymVisits.visitDate, range.start, range.end)))
    .orderBy(asc(gymVisits.visitDate));
  return rows.map((r) => r.date);
}

export interface TrainingTotals {
  days: number;
  sets: number;
  tonnageKg: number;
  cardioMinutes: number;
}

/** Training days, strength sets, Σ weight × reps (weighted sets only) and cardio minutes. */
export async function getTrainingTotals(db: DbExecutor, userId: string, range: YearRange): Promise<TrainingTotals> {
  const where = ownWorkoutsIn(userId, range);
  const [[days], [strength], [cardio]] = await Promise.all([
    db
      .select({ n: countDistinct(workouts.performedOn) })
      .from(workouts)
      .where(where),
    db
      .select({
        sets: count(),
        tonnage:
          sql<number>`coalesce(sum(case when ${strengthSets.weightKg} > 0 and ${strengthSets.reps} > 0 then ${strengthSets.weightKg} * ${strengthSets.reps} else 0 end), 0)`.mapWith(
            Number,
          ),
      })
      .from(strengthSets)
      .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
      .where(where),
    db
      .select({ minutes: sql<number>`coalesce(${sum(cardioLogs.durationMin)}, 0)`.mapWith(Number) })
      .from(cardioLogs)
      .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
      .where(where),
  ]);
  return { days: days?.n ?? 0, sets: strength?.sets ?? 0, tonnageKg: strength?.tonnage ?? 0, cardioMinutes: cardio?.minutes ?? 0 };
}

/** Exercise with the most strength sets (ties: alphabetical). */
export async function getFavoriteExercise(db: DbExecutor, userId: string, range: YearRange): Promise<{ name: string; sets: number } | null> {
  const [row] = await db
    .select({ name: exercises.name, sets: count() })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
    .where(ownWorkoutsIn(userId, range))
    .groupBy(exercises.id, exercises.name)
    .orderBy(desc(count()), asc(exercises.name))
    .limit(1);
  return row ?? null;
}

/** Muscle group with the most strength sets. */
export async function getTopMuscleGroup(db: DbExecutor, userId: string, range: YearRange): Promise<{ group: MuscleGroup; sets: number } | null> {
  const [row] = await db
    .select({ group: exercises.muscleGroup, sets: count() })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
    .where(ownWorkoutsIn(userId, range))
    .groupBy(exercises.muscleGroup)
    .orderBy(desc(count()), asc(exercises.muscleGroup))
    .limit(1);
  return row ?? null;
}

/** Heaviest weighted set (more reps break ties, then the earliest). */
export async function getHeaviestLift(db: DbExecutor, userId: string, range: YearRange): Promise<WrappedLift | null> {
  const [row] = await db
    .select({ exerciseName: exercises.name, weightKg: strengthSets.weightKg, reps: strengthSets.reps })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
    .where(and(ownWorkoutsIn(userId, range), gt(strengthSets.weightKg, 0), gt(strengthSets.reps, 0)))
    .orderBy(desc(strengthSets.weightKg), desc(strengthSets.reps), asc(workouts.performedOn))
    .limit(1);
  return row ?? null;
}

/**
 * Personal-record achievements of the range: dated by their workout, or by their unlock day in
 * the app time zone when the workout is gone.
 */
export async function countRecordsIn(db: DbExecutor, userId: string, range: YearRange): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(achievements)
    .leftJoin(workouts, eq(workouts.id, achievements.workoutId))
    .where(
      and(
        eq(achievements.userId, userId),
        isRecordCode,
        sql`coalesce(${workouts.performedOn}, ${appDate(achievements.unlockedAt)}) between ${range.start}::date and ${range.end}::date`,
      ),
    );
  return row?.n ?? 0;
}

/** Bonus XP of the achievements unlocked in the range (app time zone). */
export async function getAchievementXpIn(db: DbExecutor, userId: string, range: YearRange): Promise<number> {
  const [row] = await db
    .select({ xp: sql<number>`coalesce(${sum(achievements.xp)}, 0)`.mapWith(Number) })
    .from(achievements)
    .where(and(eq(achievements.userId, userId), sql`${appDate(achievements.unlockedAt)} between ${range.start}::date and ${range.end}::date`));
  return row?.xp ?? 0;
}

/**
 * Skill XP of the range's sets and cardio logs: the same grouping and domain formulas as the
 * lifetime totals (workouts/repository getSkillXpTotals), bounded to the range.
 */
export async function getSkillXpIn(db: DbExecutor, userId: string, range: YearRange): Promise<SkillXp> {
  const where = ownWorkoutsIn(userId, range);
  const xpMinutes = sql`least(${cardioLogs.durationMin}, ${sql.raw(String(MAX_CARDIO_XP_MINUTES))})`;
  const [strength, cardio] = await Promise.all([
    db
      .select({ muscleGroup: exercises.muscleGroup, weightKg: strengthSets.weightKg, reps: strengthSets.reps, sets: count() })
      .from(strengthSets)
      .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
      .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
      .where(where)
      .groupBy(exercises.muscleGroup, strengthSets.weightKg, strengthSets.reps),
    db
      .select({
        durationMin: sql<number>`${xpMinutes}`.mapWith(Number),
        inclinePct: cardioLogs.inclinePct,
        speedKmh: cardioLogs.speedKmh,
        rpe: cardioLogs.rpe,
        name: exercises.name,
        equipment: exercises.equipment,
        cardioType: exercises.cardioType,
        logs: count(),
      })
      .from(cardioLogs)
      .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
      .innerJoin(exercises, eq(exercises.id, cardioLogs.exerciseId))
      .where(and(where, gte(cardioLogs.durationMin, MIN_CARDIO_MINUTES)))
      .groupBy(xpMinutes, cardioLogs.inclinePct, cardioLogs.speedKmh, cardioLogs.rpe, exercises.name, exercises.equipment, exercises.cardioType),
  ]);
  return skillXpFromGroups(
    strength,
    cardio.map(({ name, equipment, cardioType, ...group }) => ({ ...group, cardioType: cardioTypeOf({ name, equipment, cardioType }) })),
  );
}

export interface WeighInSpan {
  startKg: number;
  endKg: number;
  /** Distinct days with a weigh-in. */
  weighIns: number;
}

/** First and last weigh-in of the range (same order as the weigh-in history) and how many days have one. */
export async function getWeighInSpan(db: DbExecutor, userId: string, range: YearRange): Promise<WeighInSpan | null> {
  const where = and(eq(bodyWeightLogs.userId, userId), between(bodyWeightLogs.measuredOn, range.start, range.end));
  const [[first], [last], [days]] = await Promise.all([
    db
      .select({ kg: bodyWeightLogs.weightKg })
      .from(bodyWeightLogs)
      .where(where)
      .orderBy(asc(bodyWeightLogs.measuredOn), asc(bodyWeightLogs.createdAt))
      .limit(1),
    db
      .select({ kg: bodyWeightLogs.weightKg })
      .from(bodyWeightLogs)
      .where(where)
      .orderBy(desc(bodyWeightLogs.measuredOn), desc(bodyWeightLogs.createdAt))
      .limit(1),
    db
      .select({ n: countDistinct(bodyWeightLogs.measuredOn) })
      .from(bodyWeightLogs)
      .where(where),
  ]);
  if (!first || !last) return null;
  return { startKg: first.kg, endKg: last.kg, weighIns: days?.n ?? 0 };
}

/**
 * People the user trained together with in the range, most sessions first: accepted sessions
 * where both logged (the duo bonus was awarded). Server-side ids only, never sent to a client.
 */
export async function listTogetherPartners(
  db: DbExecutor,
  userId: string,
  range: YearRange,
  limit: number,
): Promise<{ partnerId: string; sessions: number }[]> {
  const partnerId = sql<string>`case when ${trainingInvites.inviterId} = ${userId} then ${trainingInvites.inviteeId} else ${trainingInvites.inviterId} end`;
  return (
    db
      .select({ partnerId, sessions: count() })
      .from(trainingInvites)
      .where(
        and(
          or(eq(trainingInvites.inviterId, userId), eq(trainingInvites.inviteeId, userId)),
          eq(trainingInvites.status, "accepted"),
          isNotNull(trainingInvites.duoAwardedAt),
          between(trainingInvites.sessionDate, range.start, range.end),
        ),
      )
      // By position: the CASE carries a bound parameter, so repeating it would not match the select's.
      .groupBy(sql`1`)
      .orderBy(desc(count()), desc(max(trainingInvites.sessionDate)))
      .limit(limit)
  );
}
