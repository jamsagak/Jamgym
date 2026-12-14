/**
 * Guided training mode ("Entrenar"): the plan of a routine day (prescriptions,
 * warm-up, rest times, duration estimate) and the summary of a session. Writes go
 * through workouts/service (logSessionExercise); this module only adds the notes.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { achievements, cardioLogs, exercises, strengthSets, workouts, type RoutineExercise, type WorkoutRow } from "@/db/schema";
import { isPersonalRecordCode } from "@/domain/achievements";
import { cardioTypeOf, tracksSpeedAndIncline } from "@/domain/cardio";
import { addDays, DAY_NAMES_ES, isoDayOfWeek } from "@/domain/dates";
import type { SetBests } from "@/domain/logRules";
import { normalizeEquipment } from "@/domain/equipment";
import { goalsOf, secondaryGoals } from "@/domain/goals";
import { mesocyclePhase, phaseTarget, type PhaseTarget } from "@/domain/periodization";
import { GUIDE_IMAGE_PATH_RE } from "@/domain/exerciseGuide";
import { exerciseThumbnail, resolveExerciseMedia, type ExerciseDisplayMedia } from "@/domain/exerciseMedia";
import {
  buildWarmUp,
  cardioMinutesThatFit,
  dayRestSeconds,
  estimateSessionMinutes,
  isCompoundExercise,
  restSeconds,
  type WarmUp,
} from "@/domain/training";
import type { EquipmentItem, ExerciseType, Goal, MuscleGroup } from "@/domain/types";
import { accumulateSkillXp, totalXp } from "@/domain/xp";
import { ensureProfileRow } from "../athlete/repository";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { getTrainingStreak } from "../gamification/service";
import { cycleContextOf, getRecommendations } from "../progression/service";
import { getActiveRoutine } from "../routines/service";
import { finishSessionSchema, trainingDayOverrideSchema, type FinishSessionInput } from "../schemas";
import { exerciseWithMediaColumns } from "../exercises/media";
import { exerciseVisibleTo } from "../exercises/visibility";
import { getExerciseIdsLoggedOn, getPreviousBests } from "../workouts/repository";

export interface TrainingItem {
  exerciseId: string;
  name: string;
  type: ExerciseType;
  muscleGroup: MuscleGroup;
  equipment: string;
  incrementKg: number;
  compound: boolean;
  /** Rest after each set, in seconds. */
  restSec: number;
  /**
   * `images`: guide illustration paths (dataset-relative, at most 2). `media`: what the player
   * shows (resolveExerciseMedia: an uploaded demo wins). `thumbnail`: the list thumbnail URL.
   * `media` / `thumbnail` are optional for plans cached before they existed.
   */
  guide: { images: string[]; instructions: string[]; media?: ExerciseDisplayMedia; thumbnail?: string | null };
  doneToday: boolean;
  strength: {
    sets: number;
    repMin: number;
    repMax: number;
    targetReps: number;
    /** Null when the engine says "start" (find a working weight). */
    weightKg: number | null;
    /** No extra load needed: no weight or 0 kg reads "Peso corporal". */
    bodyweight: boolean;
    /** Timed hold: reps are seconds. */
    timed: boolean;
    reason: string;
    /**
     * Bests logged before today's session: the player rejects implausible sets with them.
     * Absent in sessions a phone stored before this field existed.
     */
    bests?: SetBests;
  } | null;
  /** `tracksSpeed`: treadmill only; other machines are prescribed and logged by time. */
  cardio: { durationMin: number; speedKmh: number; inclinePct: number; tracksSpeed: boolean; reason: string } | null;
}

export interface TrainingPlan {
  /** Active routine the plan comes from (guards "Guardar el cambio en mi rutina"). */
  routineId: string;
  /** The routine day's exercises as saved (today-only changes never touch them). */
  routineExercises: RoutineExercise[];
  /** True when the exercises differ from the routine just for today. */
  todayOnly: boolean;
  date: string;
  dayOfWeek: number;
  dayName: string;
  title: string;
  routineName: string;
  /** False when training another routine day today ("Entrenar este día"). */
  isToday: boolean;
  goal: Goal;
  /** This week's mesocycle effort target (deload weeks explain why it is lighter). */
  phase: PhaseTarget;
  items: TrainingItem[];
  warmUp: WarmUp;
  estimatedMinutes: number;
  streak: number;
}

/**
 * The routine day `dayOfWeek` prepared for the guided player. It is always logged
 * as `date` (today), whatever weekday it belongs to. Null without that routine day.
 *
 * `todayExercises` replaces the day's exercises for this session only (replaced or
 * skipped exercises in the preview); the routine itself is not changed.
 */
export async function getTrainingPlan(
  userId: string,
  dayOfWeek: number,
  date: string = today(),
  todayExercises?: RoutineExercise[],
): Promise<TrainingPlan | null> {
  const db = getDb();
  const override = todayExercises ? trainingDayOverrideSchema.parse(todayExercises) : null;
  const [routine, profile] = await Promise.all([getActiveRoutine(userId), ensureProfileRow(db, userId)]);
  const day = routine?.days.find((d) => d.dayOfWeek === dayOfWeek);
  if (!routine || !day) return null;
  const routineExercises = day.exercises.map(({ exerciseId, sets, repMin, repMax }) => ({ exerciseId, sets, repMin, repMax }));
  const planned = override ?? routineExercises;

  const ids = planned.map((e) => e.exerciseId);
  const [rows, logged, streak, bests] = await Promise.all([
    // Today-only exercises come from the client: only ones the user can see are used.
    ids.length
      ? db
          .select(exerciseWithMediaColumns)
          .from(exercises)
          .where(and(inArray(exercises.id, ids), exerciseVisibleTo(userId)))
      : Promise.resolve([]),
    getExerciseIdsLoggedOn(db, userId, date),
    getTrainingStreak(userId, date, db),
    getPreviousBests(db, userId, ids),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const loggedToday = new Set(logged);
  const cycle = cycleContextOf(profile, routine, date);

  const usable = planned.filter((e) => byId.has(e.exerciseId));
  const recommendations = await getRecommendations(
    userId,
    usable.map((e) => ({ exerciseId: e.exerciseId, override: { sets: e.sets, repMin: e.repMin, repMax: e.repMax } })),
    { date, cycle },
  );
  const items = usable.map((e, index): TrainingItem => {
    const row = byId.get(e.exerciseId)!;
    const rec = recommendations[index]!;
    const compound = isCompoundExercise(row);
    return {
      exerciseId: row.id,
      name: row.name,
      type: row.type,
      muscleGroup: row.muscleGroup,
      equipment: row.equipment,
      incrementKg: row.incrementKg,
      compound,
      restSec: restSeconds(profile.goal, compound),
      guide: {
        images: (row.guideImages ?? []).filter((p) => GUIDE_IMAGE_PATH_RE.test(p)).slice(0, 2),
        instructions: row.instructions ?? [],
        media: resolveExerciseMedia(row),
        thumbnail: exerciseThumbnail(row),
      },
      doneToday: loggedToday.has(row.id),
      strength:
        rec.type === "strength"
          ? {
              sets: rec.recommendation.sets,
              repMin: e.repMin,
              repMax: e.repMax,
              targetReps: rec.recommendation.targetReps,
              weightKg: rec.recommendation.weightKg,
              bodyweight: rec.bodyweight,
              timed: rec.timed,
              reason: rec.recommendation.reason,
              bests: {
                maxWeightKg: bests[row.id]?.maxWeightKg ?? null,
                maxE1rm: bests[row.id]?.maxE1rm ?? null,
              },
            }
          : null,
      cardio:
        rec.type === "cardio"
          ? {
              durationMin: rec.recommendation.durationMin,
              speedKmh: rec.recommendation.speedKmh,
              inclinePct: rec.recommendation.inclinePct,
              tracksSpeed: tracksSpeedAndIncline(rec.cardioType),
              reason: rec.recommendation.reason,
            }
          : null,
    };
  });

  // Strength as a secondary goal: the first compound lift rests like strength work.
  const rests = dayRestSeconds(profile.goal, secondaryGoals(goalsOf(profile), profile.goal), items);
  items.forEach((item, index) => {
    item.restSec = rests[index]!;
  });

  const equipment = profile.equipment?.length ? normalizeEquipment(profile.equipment as EquipmentItem[]) : null;
  const warmUp = buildWarmUp(
    items.map((i) => ({
      exerciseId: i.exerciseId,
      name: i.name,
      type: i.type,
      muscleGroup: i.muscleGroup,
      equipment: i.equipment,
      weightKg: i.strength?.weightKg ?? null,
      incrementKg: i.incrementKg,
    })),
    equipment,
  );
  // A cardio block never stretches the session past the length the athlete chose.
  let usedMinutes = estimateSessionMinutes(
    items.filter((i) => !i.cardio).map((i) => ({ type: "strength" as const, sets: i.strength?.sets ?? 0, restSec: i.restSec })),
    warmUp.minutes,
  );
  for (const item of items) {
    if (!item.cardio) continue;
    const fit = cardioMinutesThatFit(item.cardio.durationMin, profile.sessionMinutes, usedMinutes);
    if (fit < item.cardio.durationMin) {
      item.cardio = {
        ...item.cardio,
        durationMin: fit,
        reason: `${fit} minutos, para que la sesión no pase de los ${profile.sessionMinutes} min que elegiste. Si tienes más tiempo, puedes seguir a ritmo cómodo.`,
      };
    }
    usedMinutes += item.cardio.durationMin;
  }
  const estimatedMinutes = estimateSessionMinutes(
    items.map((i) =>
      i.cardio ? { type: "cardio", durationMin: i.cardio.durationMin } : { type: "strength", sets: i.strength?.sets ?? 0, restSec: i.restSec },
    ),
    warmUp.minutes,
  );

  const todayOnly =
    !!override &&
    (override.length !== routineExercises.length ||
      override.some((e, i) => {
        const r = routineExercises[i]!;
        return e.exerciseId !== r.exerciseId || e.sets !== r.sets || e.repMin !== r.repMin || e.repMax !== r.repMax;
      }));

  return {
    routineId: routine.id,
    routineExercises,
    todayOnly,
    date,
    dayOfWeek,
    dayName: day.dayName,
    title: day.title,
    routineName: routine.name,
    isToday: isoDayOfWeek(date) === dayOfWeek,
    goal: profile.goal,
    phase: phaseTarget(mesocyclePhase({ anchorDate: routine.cycleAnchor, date, experience: profile.experience, starter: cycle.starter })),
    items,
    warmUp,
    estimatedMinutes,
    streak,
  };
}

// ---------------------------------------------------------------------------
// Session summary
// ---------------------------------------------------------------------------

export interface WorkoutDigest {
  workoutId: string;
  performedOn: string;
  title: string;
  notes: string;
  exercises: { exerciseId: string; name: string; type: ExerciseType; sets: number; volumeKg: number; durationMin: number }[];
  totalSets: number;
  volumeKg: number;
  /** Skill XP of the workout's sets plus the bonus XP of the achievements it unlocked. */
  xpGained: number;
  achievements: { code: string; title: string; description: string; xp: number; record: boolean }[];
}

export interface SessionSummary extends WorkoutDigest {
  streak: number;
  nextSession: { date: string; dayName: string; title: string; exercises: number } | null;
}

const kg2 = (n: number) => Math.round(n * 100) / 100;

async function digestWorkout(db: DbExecutor, workout: WorkoutRow): Promise<WorkoutDigest> {
  const [sets, logs, unlocked] = await Promise.all([
    db
      .select({
        exerciseId: strengthSets.exerciseId,
        name: exercises.name,
        muscleGroup: exercises.muscleGroup,
        weightKg: strengthSets.weightKg,
        reps: strengthSets.reps,
      })
      .from(strengthSets)
      .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
      .where(eq(strengthSets.workoutId, workout.id))
      .orderBy(strengthSets.loggedAt, strengthSets.setNumber),
    db
      .select({
        exerciseId: cardioLogs.exerciseId,
        name: exercises.name,
        durationMin: cardioLogs.durationMin,
        speedKmh: cardioLogs.speedKmh,
        inclinePct: cardioLogs.inclinePct,
        rpe: cardioLogs.rpe,
        equipment: exercises.equipment,
        storedCardioType: exercises.cardioType,
      })
      .from(cardioLogs)
      .innerJoin(exercises, eq(exercises.id, cardioLogs.exerciseId))
      .where(eq(cardioLogs.workoutId, workout.id))
      .orderBy(cardioLogs.loggedAt),
    db
      .select({ code: achievements.code, title: achievements.title, description: achievements.description, xp: achievements.xp })
      .from(achievements)
      .where(eq(achievements.workoutId, workout.id))
      .orderBy(achievements.unlockedAt, achievements.code),
  ]);

  const byExercise = new Map<string, WorkoutDigest["exercises"][number]>();
  for (const s of sets) {
    const e = byExercise.get(s.exerciseId) ?? { exerciseId: s.exerciseId, name: s.name, type: "strength", sets: 0, volumeKg: 0, durationMin: 0 };
    e.sets += 1;
    e.volumeKg = kg2(e.volumeKg + s.weightKg * s.reps);
    byExercise.set(s.exerciseId, e);
  }
  for (const c of logs) {
    const e = byExercise.get(c.exerciseId) ?? { exerciseId: c.exerciseId, name: c.name, type: "cardio", sets: 0, volumeKg: 0, durationMin: 0 };
    e.durationMin = kg2(e.durationMin + c.durationMin);
    byExercise.set(c.exerciseId, e);
  }

  const skillXp = totalXp(
    accumulateSkillXp(
      sets,
      logs.map((c) => ({ ...c, cardioType: cardioTypeOf({ name: c.name, equipment: c.equipment, cardioType: c.storedCardioType }) })),
    ),
  );
  const bonusXp = unlocked.reduce((sum, a) => sum + a.xp, 0);
  return {
    workoutId: workout.id,
    performedOn: workout.performedOn,
    title: workout.title,
    notes: workout.notes,
    exercises: [...byExercise.values()],
    totalSets: sets.length,
    volumeKg: kg2(sets.reduce((sum, s) => sum + s.weightKg * s.reps, 0)),
    xpGained: skillXp + bonusXp,
    achievements: unlocked.map((a) => ({ ...a, record: isPersonalRecordCode(a.code) })),
  };
}

/** Next routine day strictly after `date` (within a week), for the "next session" preview. */
export async function getNextSession(userId: string, date: string = today()): Promise<SessionSummary["nextSession"]> {
  const routine = await getActiveRoutine(userId);
  if (!routine) return null;
  for (let i = 1; i <= 7; i++) {
    const d = addDays(date, i);
    const day = routine.days.find((x) => x.dayOfWeek === isoDayOfWeek(d));
    if (day) return { date: d, dayName: DAY_NAMES_ES[day.dayOfWeek] ?? "", title: day.title, exercises: day.exercises.length };
  }
  return null;
}

async function requireWorkout(db: DbExecutor, userId: string, workoutId: string): Promise<WorkoutRow> {
  const [workout] = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)));
  if (!workout) throw new UserFacingError("Ese entrenamiento ya no existe.");
  return workout;
}

/** Final screen of the guided session: totals, XP, achievements/PRs, streak and the next session. */
export async function getSessionSummary(userId: string, workoutId: string): Promise<SessionSummary> {
  const id = finishSessionSchema.shape.workoutId.parse(workoutId);
  const db = getDb();
  const date = today();
  const workout = await requireWorkout(db, userId, id);
  const [digest, streak, nextSession] = await Promise.all([
    digestWorkout(db, workout),
    getTrainingStreak(userId, date, db),
    getNextSession(userId, date),
  ]);
  return { ...digest, streak, nextSession };
}

/** "Terminar": saves the optional "¿Cómo te sentiste?" note and returns the summary. */
export async function finishWorkoutSession(userId: string, raw: FinishSessionInput): Promise<SessionSummary> {
  const input = finishSessionSchema.parse(raw);
  const db = getDb();
  const workout = await requireWorkout(db, userId, input.workoutId);
  if (input.notes) {
    const notes = workout.notes.trim() ? `${workout.notes.trim()}\n${input.notes}` : input.notes;
    await db
      .update(workouts)
      .set({ notes: notes.slice(0, 2000) })
      .where(and(eq(workouts.id, workout.id), eq(workouts.userId, userId)));
  }
  return getSessionSummary(userId, workout.id);
}

/** The most recent workout, digested (for the coach). */
export async function getLastSessionDigest(userId: string, db: DbExecutor = getDb()): Promise<WorkoutDigest | null> {
  const [last] = await db
    .select()
    .from(workouts)
    .where(eq(workouts.userId, userId))
    .orderBy(desc(workouts.performedOn), desc(workouts.createdAt))
    .limit(1);
  return last ? digestWorkout(db, last) : null;
}
