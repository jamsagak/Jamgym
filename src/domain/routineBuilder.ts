/**
 * Deterministic starter routine: used when the AI coach is not available so that
 * onboarding always ends with a routine. Pure: it receives the exercise catalog and
 * returns a routine definition ready for the routine service.
 */
import type { CardioGuidance, DayFocus, RepRanges, SplitRecommendation } from "./bodyMetrics";
import { DAY_FOCUS_TITLES } from "./bodyMetrics";
import { isAvailableWithEquipment, normalizeEquipmentName as normalize } from "./equipment";
import { isRiskyForInjuries, type InjuryArea } from "./injuries";
import { FOCUS_AREA_MUSCLES, type EquipmentAccess, type EquipmentItem, type ExerciseType, type FocusArea, type MuscleGroup } from "./types";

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

const SPREAD_PATTERNS: Record<number, number[]> = {
  1: [1],
  2: [1, 4],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 4, 5],
  6: [1, 2, 3, 4, 5, 6],
  7: [1, 2, 3, 4, 5, 6, 7],
};

/** A well-spread set of N ISO weekdays (e.g. 3 → Monday, Wednesday, Friday). */
export function spreadTrainingDays(daysPerWeek: number): number[] {
  return [...(SPREAD_PATTERNS[Math.min(7, Math.max(1, Math.round(daysPerWeek)))] ?? [1, 3, 5])];
}

/** Muscle-group slots per day focus, most important (compound) first. */
const FOCUS_SLOTS: Record<DayFocus, MuscleGroup[]> = {
  full_body: ["legs", "chest", "back", "shoulders", "glutes", "core", "biceps", "triceps"],
  upper: ["chest", "back", "shoulders", "back", "chest", "biceps", "triceps", "shoulders"],
  lower: ["legs", "glutes", "legs", "legs", "core", "legs", "glutes", "core"],
  push: ["chest", "shoulders", "chest", "triceps", "shoulders", "triceps", "chest", "core"],
  // No shoulder slot: the shoulder list starts with overhead presses, which are push work.
  pull: ["back", "back", "biceps", "back", "biceps", "core", "back", "biceps"],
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
  /** Legacy access level; used only when `equipment` is empty. */
  equipmentAccess: EquipmentAccess;
  /** Equipment multi-select; when set it decides which exercises are available. */
  equipment?: EquipmentItem[] | null;
  /** Areas to prioritize with extra weekly volume; empty / `full_body` = balanced routine. */
  focusAreas?: FocusArea[] | null;
  conservativeStart: boolean;
  catalog: CatalogExercise[];
  /** Injured areas (from the questionnaire): exercises that load them are left out. */
  injuryAreas?: readonly InjuryArea[] | null;
}

/** Muscle groups that get extra volume from the chosen focus areas. */
export function focusMuscles(focusAreas: readonly FocusArea[] | null | undefined): Set<MuscleGroup> {
  return new Set((focusAreas ?? []).flatMap((a) => FOCUS_AREA_MUSCLES[a]));
}

/** Extra sets on a prioritized muscle's first exercise of the day. */
const EXTRA_SETS = 1;

/**
 * Builds the routine: one day per chosen weekday with the split's focus, exercises
 * compatible with the equipment (compounds first: lower catalog repMin ≈ heavier
 * lift), rep ranges from the guidelines and cardio on the first N days.
 *
 * Focus areas add volume on the days whose focus trains that muscle: one extra set on
 * its existing exercise, or one extra exercise while the day is under the split's
 * exercise budget (exercisesPerSession.max).
 *
 * With `reps.firstCompound` (strength as a secondary goal) the first compound lift of
 * each strength day uses that range instead of `reps.compound`.
 */
export function buildStarterRoutine(input: BuildRoutineInput): BuiltRoutine {
  const weekdays = [...new Set(input.trainingDays)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  const items = input.equipment?.length ? input.equipment : null;
  const injured = input.injuryAreas ?? [];
  const available = input.catalog.filter(
    (e) =>
      (items ? isAvailableWithEquipment(e.equipment, items) : isEquipmentCompatible(e.equipment, input.equipmentAccess)) &&
      // The next candidate for the same muscle replaces an exercise that loads an injured area.
      !isRiskyForInjuries(e.name, injured),
  );
  const priority = focusMuscles(input.focusAreas);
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
      const strengthFirst = focus !== "cardio" && exercises.length === 0;
      exercises.push({ exerciseId: pick.id, sets: input.split.setsPerExercise, ...repRangeFor(pick, slotIndex, input.reps, strengthFirst) });
    }

    // Focus areas: extra volume for prioritized muscles this day already trains. Muscles
    // without an exercise yet get one while the day is under its exercise budget (rotating
    // by day so each gets its turn across the week); muscles already trained get +1 set.
    const muscleOf = (id: string) => input.catalog.find((c) => c.id === id)?.muscleGroup;
    const dayLimit = focus === "cardio" ? limit : input.split.exercisesPerSession.max;
    const focusHere = [...new Set(slots)].filter((m) => priority.has(m));
    const trained = new Set(exercises.map((x) => muscleOf(x.exerciseId)));
    const missing = focusHere.filter((m) => !trained.has(m));
    for (let k = 0; k < missing.length && exercises.length < dayLimit; k++) {
      const muscle = missing[(k + i) % missing.length]!;
      const extra = (byMuscle.get(muscle) ?? []).find((e) => !used.has(e.id));
      if (!extra) continue;
      used.add(extra.id);
      const item = { exerciseId: extra.id, sets: input.split.setsPerExercise, ...repRangeFor(extra, COMPOUND_SLOTS, input.reps) };
      // Keep core work last: insert before the first core exercise unless the extra is core.
      const coreAt = muscle === "core" ? -1 : exercises.findIndex((x) => muscleOf(x.exerciseId) === "core");
      if (coreAt >= 0) exercises.splice(coreAt, 0, item);
      else exercises.push(item);
    }
    for (const muscle of focusHere.filter((m) => trained.has(m))) {
      const existing = exercises.find((x) => muscleOf(x.exerciseId) === muscle);
      if (existing) existing.sets += EXTRA_SETS;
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

function repRangeFor(
  e: CatalogExercise,
  slotIndex: number,
  reps: RepRanges,
  firstOfDay = false,
): { repMin: number; repMax: number } {
  // Time-based holds (e.g. plank, reps = seconds) keep their own range.
  if (e.repMin >= 20) return { repMin: e.repMin, repMax: e.repMax };
  const compound = slotIndex < COMPOUND_SLOTS;
  const range = compound ? (firstOfDay && reps.firstCompound ? reps.firstCompound : reps.compound) : reps.accessory;
  return { repMin: range.min, repMax: range.max };
}

/** Prefer low-impact walking (on a treadmill when there is one) for a starter routine. */
function cardioRank(e: CatalogExercise): number {
  const n = normalize(e.name);
  if (n.includes("caminata")) return BODYWEIGHT.has(normalize(e.equipment)) ? 1 : 0;
  if (n.includes("bici") || n.includes("eliptica")) return 2;
  return 3;
}
