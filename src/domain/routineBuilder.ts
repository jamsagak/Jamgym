/**
 * Deterministic starter routine: used when the AI coach is not available so that
 * onboarding always ends with a routine. Pure: it receives the exercise catalog and
 * returns a routine definition ready for the routine service.
 */
import type { CardioGuidance, DayFocus, RepRanges, SplitRecommendation } from "./bodyMetrics";
import { DAY_FOCUS_TITLES } from "./bodyMetrics";
import type { EquipmentAccess, ExerciseType, MuscleGroup } from "./types";

export interface CatalogExercise {
  id: string;
  name: string;
  type: ExerciseType;
  muscleGroup: MuscleGroup;
  equipment: string;
  repMin: number;
  repMax: number;
}

export interface BuiltRoutineExercise {
  exerciseId: string;
  sets: number;
  repMin: number;
  repMax: number;
}

export interface BuiltRoutine {
  name: string;
  days: { dayOfWeek: number; title: string; exercises: BuiltRoutineExercise[] }[];
}

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

const BODYWEIGHT = new Set(["", "peso corporal", "ninguno", "sin material"]);
const DUMBBELLS = new Set(["mancuernas", "mancuerna"]);
const FREE_WEIGHTS = new Set(["barra", "barra z", "banco", "kettlebell"]);
const CARDIO_MACHINES = new Set(["cinta", "bicicleta", "eliptica", "remo"]);

/** Whether an exercise's equipment (free text, Spanish) is available with this access level. */
export function isEquipmentCompatible(equipment: string, access: EquipmentAccess): boolean {
  const e = normalize(equipment);
  if (BODYWEIGHT.has(e)) return true;
  switch (access) {
    case "full_gym":
      return true;
    case "basic_gym":
      return DUMBBELLS.has(e) || FREE_WEIGHTS.has(e) || CARDIO_MACHINES.has(e);
    case "home_dumbbells":
      return DUMBBELLS.has(e);
    case "bodyweight":
      return false;
  }
}

/** Muscle-group slots per day focus, most important (compound) first. */
const FOCUS_SLOTS: Record<DayFocus, MuscleGroup[]> = {
  full_body: ["legs", "chest", "back", "shoulders", "glutes", "core", "biceps", "triceps"],
  upper: ["chest", "back", "shoulders", "back", "chest", "biceps", "triceps", "shoulders"],
  lower: ["legs", "glutes", "legs", "legs", "core", "legs", "glutes", "core"],
  push: ["chest", "shoulders", "chest", "triceps", "shoulders", "triceps", "chest", "core"],
  pull: ["back", "back", "biceps", "shoulders", "biceps", "core", "back", "biceps"],
  legs: ["legs", "glutes", "legs", "legs", "core", "legs", "glutes", "core"],
  cardio: ["core", "core"],
};

/** The first slots of a day are the main (compound) lifts. */
const COMPOUND_SLOTS = 2;

export interface BuildRoutineInput {
  trainingDays: number[];
  split: SplitRecommendation;
  reps: RepRanges;
  cardio: CardioGuidance;
  equipmentAccess: EquipmentAccess;
  conservativeStart: boolean;
  catalog: CatalogExercise[];
}

/**
 * Builds the routine: one day per chosen weekday with the split's focus, exercises
 * compatible with the equipment (compounds first: lower catalog repMin ≈ heavier
 * lift), rep ranges from the guidelines and cardio on the first N days.
 */
export function buildStarterRoutine(input: BuildRoutineInput): BuiltRoutine {
  const weekdays = [...new Set(input.trainingDays)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  const available = input.catalog.filter((e) => isEquipmentCompatible(e.equipment, input.equipmentAccess));
  const byMuscle = new Map<MuscleGroup, CatalogExercise[]>();
  for (const e of available.filter((x) => x.type === "strength")) {
    const list = byMuscle.get(e.muscleGroup) ?? [];
    list.push(e);
    byMuscle.set(e.muscleGroup, list);
  }
  for (const list of byMuscle.values()) list.sort((a, b) => a.repMin - b.repMin || a.name.localeCompare(b.name, "es"));
  const cardioExercise = [...available]
    .filter((e) => e.type === "cardio")
    .sort((a, b) => cardioRank(a) - cardioRank(b) || a.name.localeCompare(b.name, "es"))[0];

  const perDay = input.conservativeStart ? input.split.exercisesPerSession.min : input.split.exercisesPerSession.max;
  const strengthDaysWithCardio = Math.min(weekdays.length, input.cardio.sessionsPerWeek.min);
  const focusSeen = new Map<DayFocus, number>();

  const days = weekdays.map((dayOfWeek, i) => {
    const focus = input.split.dayFocus[i % input.split.dayFocus.length] ?? "full_body";
    const occurrence = focusSeen.get(focus) ?? 0;
    focusSeen.set(focus, occurrence + 1);

    const exercises: BuiltRoutineExercise[] = [];
    const used = new Set<string>();
    const slotRepeat = new Map<MuscleGroup, number>();
    const slots = FOCUS_SLOTS[focus];
    const limit = focus === "cardio" ? slots.length : perDay;
    for (const [slotIndex, muscle] of slots.entries()) {
      if (exercises.length >= limit) break;
      const candidates = (byMuscle.get(muscle) ?? []).filter((e) => !used.has(e.id));
      if (!candidates.length) continue;
      const repeat = slotRepeat.get(muscle) ?? 0;
      slotRepeat.set(muscle, repeat + 1);
      // Rotate through candidates on repeated days (A/B variety) and repeated slots.
      const pick = candidates[(occurrence + repeat) % candidates.length]!;
      used.add(pick.id);
      exercises.push({ exerciseId: pick.id, sets: input.split.setsPerExercise, ...repRangeFor(pick, slotIndex, input.reps) });
    }

    const addCardio = cardioExercise && (focus === "cardio" || i < strengthDaysWithCardio);
    if (addCardio) exercises.push({ exerciseId: cardioExercise.id, sets: 1, repMin: 1, repMax: 1 });
    return { dayOfWeek, title: DAY_FOCUS_TITLES[focus], exercises };
  });

  return {
    name: `Rutina inicial · ${input.split.label}`,
    days: days.filter((d) => d.exercises.length > 0),
  };
}

function repRangeFor(e: CatalogExercise, slotIndex: number, reps: RepRanges): { repMin: number; repMax: number } {
  // Time-based holds (e.g. plank, reps = seconds) keep their own range.
  if (e.repMin >= 20) return { repMin: e.repMin, repMax: e.repMax };
  const range = slotIndex < COMPOUND_SLOTS ? reps.compound : reps.accessory;
  return { repMin: range.min, repMax: range.max };
}

/** Prefer low-impact walking (on a treadmill when there is one) for a starter routine. */
function cardioRank(e: CatalogExercise): number {
  const n = normalize(e.name);
  if (n.includes("caminata")) return BODYWEIGHT.has(normalize(e.equipment)) ? 1 : 0;
  if (n.includes("bici") || n.includes("eliptica")) return 2;
  return 3;
}
