import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { cardioLogs, exercises, strengthSets, workouts, type ExerciseRow, type WorkoutRow } from "@/db/schema";
import { detectAchievements } from "@/domain/achievements";
import { addDays, isoWeekKey, isoWeekRange } from "@/domain/dates";
import { missionAchievements } from "@/domain/missions";
import { epley1RM, round1 } from "@/domain/oneRepMax";
import { streakAchievements } from "@/domain/streak";
import { MUSCLE_GROUP_LABELS, type MuscleGroup } from "@/domain/types";
import { accumulateSkillXp, emptySkillXp, totalXp } from "@/domain/xp";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { requireExercise } from "../exercises/service";
import {
  awardAchievements,
  getSkillXp,
  getTrainingStreak,
  getWeeklyMissions,
  type UnlockedAchievement,
} from "../gamification/service";
import {
  logWorkoutSchema,
  sessionExerciseSchema,
  type LogWorkoutInput,
  type SessionExerciseInput,
} from "../schemas";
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

type StrengthEntry = { exerciseId: string; sets: { weightKg: number; reps: number; rpe?: number | null }[] };
type CardioEntry = {
  exerciseId: string;
  durationMin: number;
  speedKmh: number;
  inclinePct: number;
  distanceKm?: number | null;
  rpe?: number | null;
};

interface ResolvedEntries {
  ids: string[];
  strength: { exercise: ExerciseRow; sets: StrengthEntry["sets"] }[];
  cardio: (CardioEntry & { exercise: ExerciseRow })[];
}

/** Loads the exercises of the entries and checks each one is logged with the right type. */
async function resolveEntries(tx: DbExecutor, input: { strength: StrengthEntry[]; cardio: CardioEntry[] }): Promise<ResolvedEntries> {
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
  return {
    ids,
    strength: input.strength.map((entry) => ({ exercise: get(entry.exerciseId, "strength"), sets: entry.sets })),
    cardio: input.cardio.map((entry) => ({ ...entry, exercise: get(entry.exerciseId, "cardio") })),
  };
}

/**
 * Writes resolved entries into an existing workout and runs the game layer on them:
 * XP, achievements (records, milestones, level-ups, weekly), weekly missions and the
 * training streak. Set numbers continue after the sets already in the workout.
 * Must run inside the caller's transaction.
 */
async function writeEntries(
  tx: DbExecutor,
  workout: WorkoutRow,
  entries: ResolvedEntries,
  snapshot: { previousBests: Awaited<ReturnType<typeof getPreviousBests>>; skillXpBefore: Awaited<ReturnType<typeof getSkillXp>> },
): Promise<LogWorkoutResult> {
  const { strength, cardio, ids } = entries;
  const { previousBests, skillXpBefore } = snapshot;
  const todayStr = today();

  const existing = strength.length
    ? await tx
        .select({ exerciseId: strengthSets.exerciseId, n: max(strengthSets.setNumber) })
        .from(strengthSets)
        .where(and(eq(strengthSets.workoutId, workout.id), inArray(strengthSets.exerciseId, ids)))
        .groupBy(strengthSets.exerciseId)
    : [];
  const setNumbers = new Map<string, number>(existing.map((r) => [r.exerciseId, r.n ?? 0]));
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

  const week = isoWeekRange(workout.performedOn);
  const candidates = detectAchievements({
    strength: strength.map(({ exercise, sets }) => ({ exercise, sets: sets.map((s) => ({ ...s })) })),
    cardio: cardio.map((c) => ({ exercise: c.exercise, durationMin: c.durationMin, speedKmh: c.speedKmh })),
    previousBests,
    totalWorkouts: await countWorkouts(tx),
    workoutsThisWeek: await countWorkoutsBetween(tx, week.start, week.end),
    weekKey: isoWeekKey(workout.performedOn),
    skillXpBefore,
    skillXpAfter,
  });
  const unlocked = await awardAchievements(tx, candidates, workout.id);

  // Weekly missions of the current week (may now be complete).
  const { weekKey, missions } = await getWeeklyMissions(todayStr, tx);
  unlocked.push(...(await awardAchievements(tx, missionAchievements(weekKey, missions), workout.id)));

  // Training streak milestones.
  const streak = await getTrainingStreak(todayStr, tx);
  unlocked.push(...(await awardAchievements(tx, streakAchievements(streak), workout.id)));

  const xpBySkill = Object.fromEntries(Object.entries(gained).filter(([, xp]) => xp > 0));
  return {
    workoutId: workout.id,
    performedOn: workout.performedOn,
    title: workout.title,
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
}

async function snapshotBefore(tx: DbExecutor, ids: string[]) {
  // Snapshot BEFORE inserting, for records and level-ups.
  return { previousBests: await getPreviousBests(tx, ids), skillXpBefore: await getSkillXp(tx) };
}

function titleFor(entries: ResolvedEntries): string {
  return defaultTitle([...entries.strength.map((s) => s.exercise.muscleGroup), ...entries.cardio.map(() => "cardio" as const)]);
}

/**
 * Logs a workout (strength sets and/or cardio). The manual forms and the AI coach
 * both call it. Runs achievement detection, XP, weekly missions and the streak
 * inside the same transaction and returns the achievements unlocked by this workout.
 */
export async function logWorkout(raw: LogWorkoutInput): Promise<LogWorkoutResult> {
  const input = logWorkoutSchema.parse(raw);
  const db = getDb();
  const todayStr = today();
  const performedOn = input.performedOn ?? todayStr;
  if (performedOn > todayStr) throw new UserFacingError("No puedes registrar entrenamientos en el futuro.");

  return db.transaction(async (tx) => {
    const entries = await resolveEntries(tx, input);
    const snapshot = await snapshotBefore(tx, entries.ids);
    const [workout] = await tx
      .insert(workouts)
      .values({ performedOn, title: input.title || titleFor(entries), notes: input.notes ?? "" })
      .returning();
    if (!workout) throw new Error("Workout insert returned no row");
    return writeEntries(tx, workout, entries, snapshot);
  });
}

/**
 * Guided training mode: persists ONE finished exercise. Without `workoutId` it
 * creates the session's workout (dated today); with it, it appends to that same
 * workout, so a whole session is a single workouts row (workout milestones are
 * not inflated). Returns the achievements unlocked by this exercise.
 */
export async function logSessionExercise(raw: SessionExerciseInput): Promise<LogWorkoutResult> {
  const input = sessionExerciseSchema.parse(raw);
  const db = getDb();
  const todayStr = today();

  return db.transaction(async (tx) => {
    const entries = await resolveEntries(tx, {
      strength: input.strength ? [input.strength] : [],
      cardio: input.cardio ? [input.cardio] : [],
    });
    let workout: WorkoutRow | undefined;
    if (input.workoutId) {
      // Row lock: two appends to the same session never interleave their set numbers.
      [workout] = await tx.select().from(workouts).where(eq(workouts.id, input.workoutId)).for("update");
      if (!workout) throw new UserFacingError("Ese entrenamiento ya no existe (¿lo deshiciste?). Empieza uno nuevo.");
      // A session may cross midnight, but never reopen old workouts.
      if (workout.performedOn < addDays(todayStr, -1)) {
        throw new UserFacingError("Ese entrenamiento es de otro día: termínalo y empieza uno nuevo.");
      }
    }
    const snapshot = await snapshotBefore(tx, entries.ids);
    if (!workout) {
      [workout] = await tx
        .insert(workouts)
        .values({ performedOn: todayStr, title: input.title || titleFor(entries), notes: "" })
        .returning();
      if (!workout) throw new Error("Workout insert returned no row");
    }
    return writeEntries(tx, workout, entries, snapshot);
  });
}

export interface DeletedWorkout {
  workoutId: string;
  performedOn: string;
  title: string;
  strengthSets: number;
  cardioEntries: number;
  /** True when only the last log of a multi-log workout (guided session) was removed. */
  partial: boolean;
  /** Exercises whose entries were removed. */
  exercises: string[];
}

/**
 * Undo the most recent log. A log is everything written by one logWorkout /
 * logSessionExercise call (its rows share `logged_at`, the transaction time). If the
 * workout has no other log, the whole workout goes (sets, cardio and achievements
 * cascade); otherwise only that log's rows and the achievements it unlocked are removed.
 */
export async function deleteLastWorkout(): Promise<DeletedWorkout | null> {
  const db = getDb();
  return db.transaction(async (tx) => {
    // logged_at travels as text: JS dates would drop the microseconds.
    const [last] = await tx.execute<{ workout_id: string; ts: string }>(sql`
      select workout_id, logged_at::text as ts from (
        select ${strengthSets.workoutId} as workout_id, ${strengthSets.loggedAt} as logged_at from ${strengthSets}
        union all
        select ${cardioLogs.workoutId}, ${cardioLogs.loggedAt} from ${cardioLogs}
      ) logs order by logged_at desc limit 1
    `);
    const [workout] = last
      ? await tx.select().from(workouts).where(eq(workouts.id, last.workout_id))
      : await tx.select().from(workouts).orderBy(desc(workouts.createdAt)).limit(1);
    if (!workout) return null;

    const sets = await tx
      .select({ id: strengthSets.id, loggedAt: sql<string>`${strengthSets.loggedAt}::text`, name: exercises.name })
      .from(strengthSets)
      .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
      .where(eq(strengthSets.workoutId, workout.id));
    const logs = await tx
      .select({ id: cardioLogs.id, loggedAt: sql<string>`${cardioLogs.loggedAt}::text`, name: exercises.name })
      .from(cardioLogs)
      .innerJoin(exercises, eq(exercises.id, cardioLogs.exerciseId))
      .where(eq(cardioLogs.workoutId, workout.id));
    const batchSets = last ? sets.filter((s) => s.loggedAt === last.ts) : sets;
    const batchLogs = last ? logs.filter((l) => l.loggedAt === last.ts) : logs;
    const partial = batchSets.length + batchLogs.length < sets.length + logs.length;

    if (partial && last) {
      const ts = sql`${last.ts}::timestamptz`;
      await tx.delete(strengthSets).where(and(eq(strengthSets.workoutId, workout.id), eq(strengthSets.loggedAt, ts)));
      await tx.delete(cardioLogs).where(and(eq(cardioLogs.workoutId, workout.id), eq(cardioLogs.loggedAt, ts)));
      // Achievements are awarded in the same transaction as the log (same now()).
      await tx.execute(
        sql`delete from achievements where workout_id = ${workout.id} and unlocked_at >= ${last.ts}::timestamptz`,
      );
    } else {
      await tx.delete(workouts).where(eq(workouts.id, workout.id));
    }
    return {
      workoutId: workout.id,
      performedOn: workout.performedOn,
      title: workout.title,
      strengthSets: batchSets.length,
      cardioEntries: batchLogs.length,
      partial,
      exercises: [...new Set([...batchSets, ...batchLogs].map((r) => r.name))],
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
