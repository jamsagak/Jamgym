import { getDb } from "@/db/client";
import type { ExerciseRow } from "@/db/schema";
import {
  recommendCardio,
  recommendStrength,
  type CardioRecommendation,
  type StrengthRecommendation,
} from "@/domain/progression";
import { ensureProfileRow } from "../athlete/repository";
import { requireExercise } from "../exercises/service";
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
      lastSession: StrengthSessionDetail | null;
    }
  | {
      type: "cardio";
      exercise: Pick<ExerciseRow, "id" | "name" | "muscleGroup">;
      recommendation: CardioRecommendation;
      lastSession: CardioSessionDetail | null;
    };

/**
 * Next prescription for an exercise, straight from the progression engine.
 * A routine can override the rep range / sets for this exercise.
 */
export async function getRecommendation(exerciseId: string, override: RangeOverride = {}): Promise<Recommendation> {
  const db = getDb();
  const exercise = await requireExercise(exerciseId);
  const ref = { id: exercise.id, name: exercise.name, muscleGroup: exercise.muscleGroup };

  if (exercise.type === "cardio") {
    const [profile, sessions] = await Promise.all([ensureProfileRow(db), getCardioSessions(db, exercise.id, 1)]);
    const last = sessions[0] ?? null;
    return { type: "cardio", exercise: ref, recommendation: recommendCardio(last, profile.experience), lastSession: last };
  }

  const sessions = await getStrengthSessions(db, exercise.id, 3);
  const recommendation = recommendStrength(
    {
      repMin: override.repMin ?? exercise.repMin,
      repMax: override.repMax ?? exercise.repMax,
      targetSets: override.sets ?? exercise.targetSets,
      incrementKg: exercise.incrementKg,
    },
    sessions,
  );
  return { type: "strength", exercise: ref, recommendation, lastSession: sessions[0] ?? null };
}
