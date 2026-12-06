/**
 * Read queries over workouts, sets and cardio logs. Every function takes the
 * executor so it can run inside a transaction.
 */
import { and, asc, between, count, countDistinct, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { cardioLogs, exercises, strengthSets, workouts } from "@/db/schema";
import type { PreviousBests } from "@/domain/achievements";
import { epley1RM } from "@/domain/oneRepMax";
import { CYCLE_WEEKS, DELOAD_WEEK_INDEX } from "@/domain/periodization";
import type { CardioSession, StrengthSession } from "@/domain/progression";
import type { XpCardioEntry, XpStrengthEntry } from "@/domain/xp";

export interface StrengthSessionDetail extends StrengthSession {
  workoutId: string;
  sets: { setNumber: number; weightKg: number; reps: number; rpe: number | null }[];
}

export interface CardioSessionDetail extends CardioSession {
  workoutId: string;
  performedOn: string;
  distanceKm: number | null;
}

export interface SessionQueryOptions {
  /**
   * Anchor (Monday) of the active mesocycle: sessions done during its planned deload
   * weeks are skipped, so the lighter deload work is never read as a stall/regression.
   * Mirrors `isDeloadDate` in domain/periodization.ts.
   */
  skipDeloadWeeksOf?: string | null;
}

function outsideDeloadWeeks(anchor: string | null | undefined): SQL | undefined {
  if (!anchor) return undefined;
  const days = sql`(${workouts.performedOn} - ${anchor}::date)`;
  return sql`not (${days} >= 0 and (${days} / 7) % ${sql.raw(String(CYCLE_WEEKS))} = ${sql.raw(String(DELOAD_WEEK_INDEX))})`;
}

/**
 * Strength sessions for one exercise, newest first, limited by number of sessions.
 * A session is a calendar day: several logs of the same exercise on the same date
 * (e.g. reported set by set through the coach) are merged, so the progression
 * engine never mistakes them for separate sessions.
 */
export async function getStrengthSessions(
  db: DbExecutor,
  exerciseId: string,
  limit: number,
  options: SessionQueryOptions = {},
): Promise<StrengthSessionDetail[]> {
  const days = await db
    .selectDistinct({ performedOn: workouts.performedOn })
    .from(workouts)
    .innerJoin(strengthSets, eq(strengthSets.workoutId, workouts.id))
    .where(and(eq(strengthSets.exerciseId, exerciseId), outsideDeloadWeeks(options.skipDeloadWeeksOf)))
    .orderBy(desc(workouts.performedOn))
    .limit(limit);
  if (days.length === 0) return [];

  const sets = await db
    .select({
      workoutId: strengthSets.workoutId,
      performedOn: workouts.performedOn,
      weightKg: strengthSets.weightKg,
      reps: strengthSets.reps,
      rpe: strengthSets.rpe,
    })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .where(
      and(
        eq(strengthSets.exerciseId, exerciseId),
        inArray(
          workouts.performedOn,
          days.map((d) => d.performedOn),
        ),
      ),
    )
    .orderBy(asc(workouts.createdAt), asc(strengthSets.setNumber));

  return days.map(({ performedOn }) => {
    const daySets = sets.filter((set) => set.performedOn === performedOn);
    return {
      // Latest workout of the day: stable React key and the target of "undo".
      workoutId: daySets.at(-1)?.workoutId ?? performedOn,
      performedOn,
      sets: daySets.map(({ weightKg, reps, rpe }, i) => ({ setNumber: i + 1, weightKg, reps, rpe })),
    };
  });
}

/** Cardio sessions for one exercise, newest first. */
export async function getCardioSessions(
  db: DbExecutor,
  exerciseId: string,
  limit: number,
  options: SessionQueryOptions = {},
): Promise<CardioSessionDetail[]> {
  const rows = await db
    .select({
      workoutId: cardioLogs.workoutId,
      performedOn: workouts.performedOn,
      durationMin: cardioLogs.durationMin,
      speedKmh: cardioLogs.speedKmh,
      inclinePct: cardioLogs.inclinePct,
      distanceKm: cardioLogs.distanceKm,
      rpe: cardioLogs.rpe,
    })
    .from(cardioLogs)
    .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
    .where(and(eq(cardioLogs.exerciseId, exerciseId), outsideDeloadWeeks(options.skipDeloadWeeksOf)))
    .orderBy(desc(workouts.performedOn), desc(workouts.createdAt), desc(cardioLogs.id))
    .limit(limit);
  return rows;
}

/** Best marks per exercise across all history (computed with the domain formulas). */
export async function getPreviousBests(db: DbExecutor, exerciseIds: string[]): Promise<Record<string, PreviousBests>> {
  const result: Record<string, PreviousBests> = {};
  if (exerciseIds.length === 0) return result;
  for (const id of exerciseIds) result[id] = { maxWeightKg: null, maxE1rm: null, maxDurationMin: null, maxSpeedKmh: null };

  const sets = await db
    .select({ exerciseId: strengthSets.exerciseId, weightKg: strengthSets.weightKg, reps: strengthSets.reps })
    .from(strengthSets)
    .where(inArray(strengthSets.exerciseId, exerciseIds));
  for (const s of sets) {
    const best = result[s.exerciseId]!;
    if (s.weightKg > 0) best.maxWeightKg = Math.max(best.maxWeightKg ?? 0, s.weightKg);
    const e1rm = epley1RM(s.weightKg, s.reps);
    if (e1rm > 0) best.maxE1rm = Math.max(best.maxE1rm ?? 0, e1rm);
  }

  const logs = await db
    .select({ exerciseId: cardioLogs.exerciseId, durationMin: cardioLogs.durationMin, speedKmh: cardioLogs.speedKmh })
    .from(cardioLogs)
    .where(inArray(cardioLogs.exerciseId, exerciseIds));
  for (const l of logs) {
    const best = result[l.exerciseId]!;
    best.maxDurationMin = Math.max(best.maxDurationMin ?? 0, l.durationMin);
    best.maxSpeedKmh = Math.max(best.maxSpeedKmh ?? 0, l.speedKmh);
  }
  return result;
}

/** Everything needed to compute skill XP with the domain functions. */
export async function getXpEntries(db: DbExecutor): Promise<{ strength: XpStrengthEntry[]; cardio: XpCardioEntry[] }> {
  const strength = await db
    .select({ muscleGroup: exercises.muscleGroup, weightKg: strengthSets.weightKg, reps: strengthSets.reps })
    .from(strengthSets)
    .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId));
  const cardio = await db
    .select({ durationMin: cardioLogs.durationMin, inclinePct: cardioLogs.inclinePct, speedKmh: cardioLogs.speedKmh })
    .from(cardioLogs);
  return { strength, cardio };
}

export async function countWorkouts(db: DbExecutor): Promise<number> {
  const [row] = await db.select({ n: count() }).from(workouts);
  return row?.n ?? 0;
}

export async function getTrainedDatesBetween(db: DbExecutor, start: string, end: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ performedOn: workouts.performedOn })
    .from(workouts)
    .where(between(workouts.performedOn, start, end));
  return rows.map((r) => r.performedOn);
}

export async function countWorkoutsBetween(db: DbExecutor, start: string, end: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(workouts)
    .where(between(workouts.performedOn, start, end));
  return row?.n ?? 0;
}

export async function countCardioBetween(db: DbExecutor, start: string, end: string): Promise<number> {
  const [row] = await db
    .select({ n: countDistinct(cardioLogs.id) })
    .from(cardioLogs)
    .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
    .where(between(workouts.performedOn, start, end));
  return row?.n ?? 0;
}

export async function getExerciseIdsLoggedOn(db: DbExecutor, date: string): Promise<string[]> {
  const rows = await db.execute<{ exercise_id: string }>(sql`
    select s.exercise_id from ${strengthSets} s join ${workouts} w on w.id = s.workout_id where w.performed_on = ${date}
    union
    select c.exercise_id from ${cardioLogs} c join ${workouts} w on w.id = c.workout_id where w.performed_on = ${date}
  `);
  return Array.from(rows, (r) => r.exercise_id);
}

export async function getLastWorkoutDate(db: DbExecutor): Promise<string | null> {
  const [row] = await db
    .select({ performedOn: workouts.performedOn })
    .from(workouts)
    .orderBy(desc(workouts.performedOn))
    .limit(1);
  return row?.performedOn ?? null;
}
