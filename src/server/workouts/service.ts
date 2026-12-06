import { desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { cardioLogs, exercises, strengthSets, workouts, type ExerciseRow } from "@/db/schema";
import { detectAchievements } from "@/domain/achievements";
import { isoWeekKey, isoWeekRange } from "@/domain/dates";
import { missionAchievements } from "@/domain/missions";
import { epley1RM, round1 } from "@/domain/oneRepMax";
import { MUSCLE_GROUP_LABELS, type MuscleGroup } from "@/domain/types";
import { accumulateSkillXp, emptySkillXp, totalXp } from "@/domain/xp";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { requireExercise } from "../exercises/service";
import { awardAchievements, getSkillXp, getWeeklyMissions, type UnlockedAchievement } from "../gamification/service";
import { logWorkoutSchema, type LogWorkoutInput } from "../schemas";
import {
  countWorkouts,
  countWorkoutsBetween,
  getCardioSessions,
  getPreviousBests,
  getStrengthSessions,
} from "./repository";

export interface LoggedStrengthSummary {
  exerciseId: string;
  exerciseName: string;
  sets: { weightKg: number; reps: number; rpe: number | null }[];
}

export interface LoggedCardioSummary {
  exerciseId: string;
  exerciseName: string;
  durationMin: number;
  speedKmh: number;
  inclinePct: number;
  distanceKm: number | null;
  rpe: number | null;
}

export interface LogWorkoutResult {
  workoutId: string;
  performedOn: string;
  title: string;
  strength: LoggedStrengthSummary[];
  cardio: LoggedCardioSummary[];
  xpGained: number;
  xpBySkill: Partial<Record<MuscleGroup, number>>;
  unlocked: UnlockedAchievement[];
}

function defaultTitle(groups: MuscleGroup[]): string {
  const unique = [...new Set(groups)];
  return unique.length ? unique.map((g) => MUSCLE_GROUP_LABELS[g]).join(" · ") : "Entrenamiento";
}

/**
 * Logs a workout (strength sets and/or cardio). This is the ONLY write path for
 * training data: the manual forms and the AI coach both call it. Runs achievement
 * detection, XP and weekly missions inside the same transaction and returns the
 * achievements unlocked by this workout.
 */
export async function logWorkout(raw: LogWorkoutInput): Promise<LogWorkoutResult> {
  const input = logWorkoutSchema.parse(raw);
  const db = getDb();
  const todayStr = today();
  const performedOn = input.performedOn ?? todayStr;
  if (performedOn > todayStr) throw new UserFacingError("No puedes registrar entrenamientos en el futuro.");

  return db.transaction(async (tx) => {
    const ids = [...new Set([...input.strength.map((s) => s.exerciseId), ...input.cardio.map((c) => c.exerciseId)])];
    const rows = await tx.select().from(exercises).where(inArray(exercises.id, ids));
    const byId = new Map<string, ExerciseRow>(rows.map((r) => [r.id, r]));
    const get = (id: string, type: "strength" | "cardio") => {
      const exercise = byId.get(id);
      if (!exercise) throw new UserFacingError(`No existe el ejercicio ${id}.`);
      if (exercise.type !== type) {
        throw new UserFacingError(
          type === "strength"
            ? `"${exercise.name}" es un ejercicio de cardio: regístralo con duración y velocidad.`
            : `"${exercise.name}" es un ejercicio de fuerza: regístralo con series y repeticiones.`,
        );
      }
      return exercise;
    };
    const strength = input.strength.map((entry) => ({ exercise: get(entry.exerciseId, "strength"), sets: entry.sets }));
    const cardio = input.cardio.map((entry) => ({ ...entry, exercise: get(entry.exerciseId, "cardio") }));

    // Snapshot BEFORE inserting, for records and level-ups.
    const previousBests = await getPreviousBests(tx, ids);
    const skillXpBefore = await getSkillXp(tx);

    const title =
      input.title || defaultTitle([...strength.map((s) => s.exercise.muscleGroup), ...cardio.map(() => "cardio" as const)]);
    const [workout] = await tx
      .insert(workouts)
      .values({ performedOn, title, notes: input.notes ?? "" })
      .returning();
    if (!workout) throw new Error("Workout insert returned no row");

    const setNumbers = new Map<string, number>();
    const setRows = strength.flatMap(({ exercise, sets }) =>
      sets.map((s) => {
        const n = (setNumbers.get(exercise.id) ?? 0) + 1;
        setNumbers.set(exercise.id, n);
        return { workoutId: workout.id, exerciseId: exercise.id, setNumber: n, weightKg: s.weightKg, reps: s.reps, rpe: s.rpe ?? null };
      }),
    );
    if (setRows.length) await tx.insert(strengthSets).values(setRows);
    if (cardio.length) {
      await tx.insert(cardioLogs).values(
        cardio.map((c) => ({
          workoutId: workout.id,
          exerciseId: c.exercise.id,
          durationMin: c.durationMin,
          speedKmh: c.speedKmh,
          inclinePct: c.inclinePct,
          distanceKm: c.distanceKm ?? null,
          rpe: c.rpe ?? null,
        })),
      );
    }

    const gained = accumulateSkillXp(
      strength.flatMap(({ exercise, sets }) =>
        sets.map((s) => ({ muscleGroup: exercise.muscleGroup, weightKg: s.weightKg, reps: s.reps })),
      ),
      cardio,
      emptySkillXp(),
    );
    const skillXpAfter = { ...skillXpBefore };
    for (const [muscle, xp] of Object.entries(gained) as [MuscleGroup, number][]) skillXpAfter[muscle] += xp;

    const week = isoWeekRange(performedOn);
    const candidates = detectAchievements({
      strength: strength.map(({ exercise, sets }) => ({ exercise, sets: sets.map((s) => ({ ...s })) })),
      cardio: cardio.map((c) => ({ exercise: c.exercise, durationMin: c.durationMin, speedKmh: c.speedKmh })),
      previousBests,
      totalWorkouts: await countWorkouts(tx),
      workoutsThisWeek: await countWorkoutsBetween(tx, week.start, week.end),
      weekKey: isoWeekKey(performedOn),
      skillXpBefore,
      skillXpAfter,
    });
    const unlocked = await awardAchievements(tx, candidates, workout.id);

    // Weekly missions of the current week (may now be complete).
    const { weekKey, missions } = await getWeeklyMissions(todayStr, tx);
    unlocked.push(...(await awardAchievements(tx, missionAchievements(weekKey, missions), workout.id)));

    const xpBySkill = Object.fromEntries(Object.entries(gained).filter(([, xp]) => xp > 0));
    return {
      workoutId: workout.id,
      performedOn,
      title,
      strength: strength.map(({ exercise, sets }) => ({
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        sets: sets.map((s) => ({ weightKg: s.weightKg, reps: s.reps, rpe: s.rpe ?? null })),
      })),
      cardio: cardio.map((c) => ({
        exerciseId: c.exercise.id,
        exerciseName: c.exercise.name,
        durationMin: c.durationMin,
        speedKmh: c.speedKmh,
        inclinePct: c.inclinePct,
        distanceKm: c.distanceKm ?? null,
        rpe: c.rpe ?? null,
      })),
      xpGained: totalXp(gained),
      xpBySkill,
      unlocked,
    };
  });
}

export interface DeletedWorkout {
  workoutId: string;
  performedOn: string;
  title: string;
  strengthSets: number;
  cardioEntries: number;
}

/** Undo: deletes the most recently created workout (its sets, cardio and achievements cascade). */
export async function deleteLastWorkout(): Promise<DeletedWorkout | null> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [last] = await tx.select().from(workouts).orderBy(desc(workouts.createdAt)).limit(1);
    if (!last) return null;
    const sets = await tx.select({ id: strengthSets.id }).from(strengthSets).where(eq(strengthSets.workoutId, last.id));
    const logs = await tx.select({ id: cardioLogs.id }).from(cardioLogs).where(eq(cardioLogs.workoutId, last.id));
    await tx.delete(workouts).where(eq(workouts.id, last.id));
    return {
      workoutId: last.id,
      performedOn: last.performedOn,
      title: last.title,
      strengthSets: sets.length,
      cardioEntries: logs.length,
    };
  });
}

export type ExerciseHistory =
  | {
      type: "strength";
      exercise: { id: string; name: string };
      sessions: {
        workoutId: string;
        performedOn: string;
        topWeightKg: number;
        bestE1rm: number;
        totalReps: number;
        sets: { setNumber: number; weightKg: number; reps: number; rpe: number | null }[];
      }[];
    }
  | {
      type: "cardio";
      exercise: { id: string; name: string };
      sessions: {
        workoutId: string;
        performedOn: string;
        durationMin: number;
        speedKmh: number;
        inclinePct: number;
        distanceKm: number | null;
        rpe: number | null;
      }[];
    };

/** History for one exercise, newest first. */
export async function getExerciseHistory(exerciseId: string, limit = 10): Promise<ExerciseHistory> {
  const db = getDb();
  const exercise = await requireExercise(exerciseId);
  const ref = { id: exercise.id, name: exercise.name };
  const capped = Math.min(Math.max(1, limit), 100);
  if (exercise.type === "cardio") {
    return { type: "cardio", exercise: ref, sessions: await getCardioSessions(db, exercise.id, capped) };
  }
  const sessions = await getStrengthSessions(db, exercise.id, capped);
  return {
    type: "strength",
    exercise: ref,
    sessions: sessions.map((s) => ({
      workoutId: s.workoutId,
      performedOn: s.performedOn,
      topWeightKg: s.sets.reduce((m, x) => Math.max(m, x.weightKg), 0),
      bestE1rm: round1(s.sets.reduce((m, x) => Math.max(m, epley1RM(x.weightKg, x.reps)), 0)),
      totalReps: s.sets.reduce((m, x) => m + x.reps, 0),
      sets: s.sets,
    })),
  };
}
