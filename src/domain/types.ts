/**
 * Shared domain vocabulary. Pure TypeScript: no framework or database imports.
 */

export const MUSCLE_GROUPS = [
  "chest",
  "back",
  "shoulders",
  "biceps",
  "triceps",
  "legs",
  "glutes",
  "core",
  "cardio",
] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

export const EXERCISE_TYPES = ["strength", "cardio"] as const;
export type ExerciseType = (typeof EXERCISE_TYPES)[number];

export const GOALS = ["hypertrophy", "strength", "fat_loss", "general"] as const;
export type Goal = (typeof GOALS)[number];

export const EXPERIENCE_LEVELS = ["beginner", "intermediate", "advanced"] as const;
export type Experience = (typeof EXPERIENCE_LEVELS)[number];

/** Spanish labels used by the UI and by the coach. */
export const MUSCLE_GROUP_LABELS: Record<MuscleGroup, string> = {
  chest: "Pecho",
  back: "Espalda",
  shoulders: "Hombros",
  biceps: "Bíceps",
  triceps: "Tríceps",
  legs: "Piernas",
  glutes: "Glúteos",
  core: "Core",
  cardio: "Cardio",
};

export const GOAL_LABELS: Record<Goal, string> = {
  hypertrophy: "Hipertrofia",
  strength: "Fuerza",
  fat_loss: "Pérdida de grasa",
  general: "Salud general",
};

export const EXPERIENCE_LABELS: Record<Experience, string> = {
  beginner: "Principiante",
  intermediate: "Intermedio",
  advanced: "Avanzado",
};

/** Muscle groups that progress in smaller jumps (default increment 1 kg instead of 2.5 kg). */
const SMALL_MUSCLES: ReadonlySet<MuscleGroup> = new Set(["biceps", "triceps", "shoulders", "core"]);

export function defaultIncrementKg(muscleGroup: MuscleGroup): number {
  return SMALL_MUSCLES.has(muscleGroup) ? 1 : 2.5;
}
