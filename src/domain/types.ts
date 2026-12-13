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

/**
 * Training goals. `recomposition` ("verse mejor") = lose fat and gain muscle at the
 * same time. New values are appended (Postgres enums only grow at the end).
 */
export const GOALS = ["hypertrophy", "strength", "fat_loss", "general", "recomposition"] as const;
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
  recomposition: "Recomposición corporal",
};

/** Member-facing goal names: the questionnaire and its summary use the same words. */
export const GOAL_TITLES: Record<Goal, string> = {
  hypertrophy: "Ganar músculo",
  strength: "Ganar fuerza",
  fat_loss: "Perder grasa",
  recomposition: "Recomposición corporal",
  general: "Mantenerse en forma",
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

// ---------------------------------------------------------------------------
// Onboarding / body profile vocabulary
// ---------------------------------------------------------------------------

/** Biological sex, used only by the energy and body-fat formulas. */
export const SEXES = ["male", "female"] as const;
export type Sex = (typeof SEXES)[number];

export const ACTIVITY_LEVELS = ["sedentary", "light", "moderate", "active", "very_active"] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];

export const EQUIPMENT_ACCESS = ["full_gym", "basic_gym", "home_dumbbells", "bodyweight"] as const;
export type EquipmentAccess = (typeof EQUIPMENT_ACCESS)[number];

export const SESSION_LENGTHS = [30, 45, 60, 90] as const;

export const SEX_LABELS: Record<Sex, string> = {
  male: "Hombre",
  female: "Mujer",
};

export const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: "Sedentario",
  light: "Poco activo",
  moderate: "Moderado",
  active: "Activo",
  very_active: "Muy activo",
};

export const ACTIVITY_DESCRIPTIONS: Record<ActivityLevel, string> = {
  sedentary: "Trabajo sentado, casi no camino y no hago ejercicio.",
  light: "Camino un poco a diario o hago ejercicio suave 1–2 veces por semana.",
  moderate: "Me muevo bastante o hago ejercicio 3–4 veces por semana.",
  active: "Trabajo de pie/físico o hago deporte casi todos los días.",
  very_active: "Trabajo físico duro y además entreno a diario.",
};

export const EQUIPMENT_LABELS: Record<EquipmentAccess, string> = {
  full_gym: "Gimnasio completo",
  basic_gym: "Gimnasio básico",
  home_dumbbells: "Casa con mancuernas",
  bodyweight: "Solo peso corporal",
};

export const EQUIPMENT_DESCRIPTIONS: Record<EquipmentAccess, string> = {
  full_gym: "Barras, mancuernas, poleas y máquinas.",
  basic_gym: "Barras, mancuernas y banco; sin poleas ni máquinas.",
  home_dumbbells: "Mancuernas en casa y tu propio peso.",
  bodyweight: "Sin material: flexiones, sentadillas, planchas…",
};

/** One-letter weekday chips, ISO order (index 1 = Monday … 7 = Sunday). */
export const WEEKDAY_SHORT_ES = ["", "L", "M", "X", "J", "V", "S", "D"] as const;

// ---------------------------------------------------------------------------
// Onboarding v2: motivations, focus areas and equipment (stored as text[])
// ---------------------------------------------------------------------------

/** What drives the athlete. The coach uses it only for tone. */
export const MOTIVATIONS = ["health", "weight_loss", "appearance", "stress_relief", "energy", "enjoyment"] as const;
export type Motivation = (typeof MOTIVATIONS)[number];

export const MOTIVATION_LABELS: Record<Motivation, string> = {
  health: "Salud",
  weight_loss: "Perder peso",
  appearance: "Apariencia",
  stress_relief: "Aliviar el estrés",
  energy: "Más energía",
  enjoyment: "Disfrutar",
};

/** Body areas the athlete wants to prioritize. `full_body` is exclusive with the rest. */
export const FOCUS_AREAS = ["full_body", "chest", "back", "arms", "shoulders", "abs", "legs", "glutes"] as const;
export type FocusArea = (typeof FOCUS_AREAS)[number];

export const FOCUS_AREA_LABELS: Record<FocusArea, string> = {
  full_body: "Cuerpo completo",
  chest: "Pecho",
  back: "Espalda",
  arms: "Brazos",
  shoulders: "Hombros",
  abs: "Abdomen",
  legs: "Piernas",
  glutes: "Glúteos",
};

/** Muscle groups behind each focus area (`full_body` = no specific priority). */
export const FOCUS_AREA_MUSCLES: Record<FocusArea, MuscleGroup[]> = {
  full_body: [],
  chest: ["chest"],
  back: ["back"],
  arms: ["biceps", "triceps"],
  shoulders: ["shoulders"],
  abs: ["core"],
  legs: ["legs"],
  glutes: ["glutes"],
};

/** Equipment the athlete has (multi-select). `full_gym` implies every other item. */
export const EQUIPMENT_ITEMS = ["bodyweight", "dumbbells", "barbell", "kettlebells", "machines", "full_gym"] as const;
export type EquipmentItem = (typeof EQUIPMENT_ITEMS)[number];

export const EQUIPMENT_ITEM_LABELS: Record<EquipmentItem, string> = {
  bodyweight: "Peso corporal",
  dumbbells: "Mancuernas",
  barbell: "Barra y discos",
  kettlebells: "Kettlebells",
  machines: "Máquinas y poleas",
  full_gym: "Gimnasio completo",
};
