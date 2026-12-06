import { getDb, type DbExecutor } from "@/db/client";
import type { ExerciseRow } from "@/db/schema";
import {
  applyPhaseToCardio,
  applyPhaseToStrength,
  mesocycleAnchor,
  mesocyclePhase,
  type PhaseTarget,
} from "@/domain/periodization";
import {
  recommendCardio,
  recommendStrength,
  type CardioRecommendation,
  type StrengthRecommendation,
} from "@/domain/progression";
import type { Experience } from "@/domain/types";
import { ensureProfileRow } from "../athlete/repository";
import { today } from "../clock";
import { requireExercise } from "../exercises/service";
import { getActiveRoutineRow } from "../routines/repository";
import {
  getCardioSessions,
  getStrengthSessions,
  type CardioSessionDetail,
  type StrengthSessionDetail,
} from "../workouts/repository";

export interface RangeOverride {
  sets?: number;
  repMin?: number;
  repMax?: number;
}

export type Recommendation =
  | {
      type: "strength";
      exercise: Pick<ExerciseRow, "id" | "name" | "muscleGroup">;
      recommendation: StrengthRecommendation;
      /** The session the engine progressed from (planned deload-week sessions are skipped). */
      lastSession: StrengthSessionDetail | null;
      /** This week's mesocycle phase (effort target, deload adjustments). Null without an active routine. */
      phase: PhaseTarget | null;
    }
  | {
      type: "cardio";
      exercise: Pick<ExerciseRow, "id" | "name" | "muscleGroup">;
      recommendation: CardioRecommendation;
      lastSession: CardioSessionDetail | null;
      phase: PhaseTarget | null;
    };

/** What periodization needs: the active routine's cycle anchor and the athlete's experience. */
export interface CycleContext {
  /** Null without an active routine (no planned cycle). */
  anchorDate: string | null;
  experience: Experience;
}

export async function getCycleContext(userId: string, db: DbExecutor = getDb()): Promise<CycleContext> {
  const [routine, profile] = await Promise.all([getActiveRoutineRow(db, userId), ensureProfileRow(db, userId)]);
  return {
    anchorDate: routine
      ? mesocycleAnchor({ cycleStartDate: routine.cycleStartDate, routineStartedOn: today(routine.createdAt) })
      : null,
    experience: profile.experience,
  };
}

export interface RecommendationOptions {
  /** Date whose mesocycle week applies (default: today). */
  date?: string;
  /** Pre-loaded cycle context (avoids re-reading it per exercise). */
  cycle?: CycleContext;
}

/**
 * Next prescription for an exercise: the progression engine's result with this week's
 * mesocycle phase applied on top. A routine can override the rep range / sets.
 * Sessions done during planned deload weeks are ignored, so the lighter deload work
 * never reads as a stall and the week after a deload resumes from pre-deload numbers.
 */
export async function getRecommendation(
  userId: string,
  exerciseId: string,
  override: RangeOverride = {},
  options: RecommendationOptions = {},
): Promise<Recommendation> {
  const db = getDb();
  const [exercise, cycle] = await Promise.all([
    requireExercise(userId, exerciseId),
    options.cycle ?? getCycleContext(userId, db),
  ]);
  const ref = { id: exercise.id, name: exercise.name, muscleGroup: exercise.muscleGroup };
  const query = { skipDeloadWeeksOf: cycle.anchorDate };
  const phase = cycle.anchorDate
    ? mesocyclePhase({ anchorDate: cycle.anchorDate, date: options.date ?? today(), experience: cycle.experience })
    : null;

  if (exercise.type === "cardio") {
    const sessions = await getCardioSessions(db, userId, exercise.id, 1, query);
    const last = sessions[0] ?? null;
    const base = recommendCardio(last, cycle.experience);
    const phased = phase ? applyPhaseToCardio(base, phase) : null;
    return {
      type: "cardio",
      exercise: ref,
      recommendation: phased?.recommendation ?? base,
      lastSession: last,
      phase: phased?.phase ?? null,
    };
  }

  const sessions = await getStrengthSessions(db, userId, exercise.id, 3, query);
  const base = recommendStrength(
    {
      repMin: override.repMin ?? exercise.repMin,
      repMax: override.repMax ?? exercise.repMax,
      targetSets: override.sets ?? exercise.targetSets,
      incrementKg: exercise.incrementKg,
    },
    sessions,
  );
  const phased = phase ? applyPhaseToStrength(base, phase, exercise.incrementKg) : null;
  return {
    type: "strength",
    exercise: ref,
    recommendation: phased?.recommendation ?? base,
    lastSession: sessions[0] ?? null,
    phase: phased?.phase ?? null,
  };
}
