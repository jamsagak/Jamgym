/**
 * Deterministic starter routine: used when the AI coach is not available so that
 * onboarding always ends with a routine. Pure: it receives the exercise catalog and
 * returns a routine definition ready for the routine service.
 */
import type { CardioGuidance, DayFocus, Range, RepRanges, SplitRecommendation, TrainingGuidelines } from "./bodyMetrics";
import { DAY_FOCUS_TITLES } from "./bodyMetrics";
import { isAvailableWithEquipment, normalizeEquipmentName as normalize } from "./equipment";
import { injuryAreas as injuryAreasOf, isRiskyForInjuries, type InjuryArea } from "./injuries";
import { isCompoundExercise } from "./training";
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

/**
 * Free-weight lifts with a high skill and load demand (normalized names): barbell squats,
 * deadlifts, pull-ups and similar. A deconditioned start leaves them out, so a machine or
 * dumbbell variant for the same muscle takes the slot.
 */
const HIGH_DEMAND_LIFTS =
  /(^sentadilla$|\bsentadilla (frontal|trasera|con barra|hack)\b|\bpeso muerto\b(?! rumano con mancuernas)|\bdominadas?\b|\bbuenos dias\b|\bhiperextensiones\b|\bswing\b|\belevacion de piernas colgado\b|^fondos$|\bremo con barra\b|\bremo en t\b|\bpress militar\b)/;

/** Whether a deconditioned start leaves this exercise out of the starter routine. */
export function isHighDemandLift(exerciseName: string): boolean {
  return HIGH_DEMAND_LIFTS.test(normalize(exerciseName));
}

/** Machines and cables first, then dumbbells, bodyweight and the rest (barbells). */
function gentleRank(e: CatalogExercise): number {
  const equipment = normalize(e.equipment);
  if (equipment === "maquina" || equipment === "polea") return 0;
  if (DUMBBELLS.has(equipment)) return 1;
  if (BODYWEIGHT.has(equipment)) return 2;
  return 3;
}

/** Sessions this short are strength only: a cardio block would not fit in the time. */
export const SHORT_SESSION_MINUTES = 30;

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
  /** Deconditioned start: machine and dumbbell variants instead of high-demand barbell lifts. */
  deconditioned?: boolean;
  /** Chosen session length: sessions of SHORT_SESSION_MINUTES or less get no cardio block on strength days. */
  sessionMinutes?: number | null;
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
 * each strength day uses that range instead of `reps.compound`. Every compound lift gets the
 * compound range, wherever it lands in the day, and heavy barbell lifts never go above 10 reps.
 *
 * `deconditioned` leaves out high-demand lifts and prefers machines, cables and dumbbells.
 * Short sessions (30 min or less) skip the cardio block on strength days.
 */
export function buildStarterRoutine(input: BuildRoutineInput): BuiltRoutine {
  const weekdays = [...new Set(input.trainingDays)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  const items = input.equipment?.length ? input.equipment : null;
  const injured = input.injuryAreas ?? [];
  const available = input.catalog.filter(
    (e) =>
      (items ? isAvailableWithEquipment(e.equipment, items) : isEquipmentCompatible(e.equipment, input.equipmentAccess)) &&
      // The next candidate for the same muscle replaces an exercise that loads an injured area.
      !isRiskyForInjuries(e.name, injured) &&
      !(input.deconditioned && isHighDemandLift(e.name)),
  );
  const priority = focusMuscles(input.focusAreas);
  const byMuscle = new Map<MuscleGroup, CatalogExercise[]>();
  for (const e of available.filter((x) => x.type === "strength")) {
    const list = byMuscle.get(e.muscleGroup) ?? [];
    list.push(e);
    byMuscle.set(e.muscleGroup, list);
  }
  const byLoad = (a: CatalogExercise, b: CatalogExercise) => a.repMin - b.repMin || a.name.localeCompare(b.name, "es");
  const gentle = (a: CatalogExercise, b: CatalogExercise) =>
    gentleRank(a) - gentleRank(b) || Number(isCompoundExercise(b)) - Number(isCompoundExercise(a)) || byLoad(a, b);
  for (const list of byMuscle.values()) list.sort(input.deconditioned ? gentle : byLoad);
  const cardioExercise = [...available]
    .filter((e) => e.type === "cardio")
    .sort((a, b) => cardioRank(a) - cardioRank(b) || a.name.localeCompare(b.name, "es"))[0];

  const perDay = input.conservativeStart ? input.split.exercisesPerSession.min : input.split.exercisesPerSession.max;
  const shortSessions = input.sessionMinutes != null && input.sessionMinutes <= SHORT_SESSION_MINUTES;
  const strengthDaysWithCardio = shortSessions ? 0 : Math.min(weekdays.length, input.cardio.sessionsPerWeek.min);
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
      const left = (byMuscle.get(muscle) ?? []).filter((e) => !used.has(e.id));
      // The day's main lifts stay compound when there is one left (rotation must not land on an isolation move).
      const compounds = slotIndex < COMPOUND_SLOTS ? left.filter(isCompoundExercise) : [];
      const candidates = compounds.length ? compounds : left;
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

/** Heavy lifts (catalog range topping out at 8 reps or less, e.g. deadlift 3–6) never go above this. */
const HEAVY_LIFT_MAX_REPS = 10;

function repRangeFor(
  e: CatalogExercise,
  slotIndex: number,
  reps: RepRanges,
  firstOfDay = false,
): { repMin: number; repMax: number } {
  // Time-based holds (e.g. plank, reps = seconds) keep their own range.
  if (e.repMin >= 20) return { repMin: e.repMin, repMax: e.repMax };
  const compound = slotIndex < COMPOUND_SLOTS || isCompoundExercise(e);
  const range = compound ? (firstOfDay && reps.firstCompound ? reps.firstCompound : reps.compound) : reps.accessory;
  if (e.repMax <= 8) {
    const repMax = Math.min(range.max, HEAVY_LIFT_MAX_REPS);
    return { repMin: Math.min(range.min, repMax - 2), repMax };
  }
  return { repMin: range.min, repMax: range.max };
}

/** What the starter routine needs from the profile (saved row or questionnaire answers). */
export interface StarterRoutineProfile {
  trainingDays: number[] | null;
  daysPerWeek: number;
  equipmentAccess: EquipmentAccess | null;
  equipment: EquipmentItem[] | null;
  focusAreas: FocusArea[] | null;
  injuries: string | null;
  sessionMinutes: number | null;
}

/**
 * The starter routine for a profile and its guidelines: the single source for the routine
 * onboarding creates and for the numbers its summary shows.
 */
export function buildStarterRoutineFor(
  profile: StarterRoutineProfile,
  guidelines: Pick<TrainingGuidelines, "split" | "reps" | "cardio" | "safety">,
  catalog: CatalogExercise[],
): BuiltRoutine {
  return buildStarterRoutine({
    trainingDays: profile.trainingDays?.length ? profile.trainingDays : spreadTrainingDays(profile.daysPerWeek),
    split: guidelines.split,
    reps: guidelines.reps,
    cardio: guidelines.cardio,
    equipmentAccess: profile.equipmentAccess ?? "full_gym",
    equipment: profile.equipment,
    focusAreas: profile.focusAreas,
    conservativeStart: guidelines.safety.conservativeStart,
    deconditioned: guidelines.safety.deconditioned,
    sessionMinutes: profile.sessionMinutes,
    catalog,
    injuryAreas: injuryAreasOf(profile.injuries),
  });
}

export interface RoutineVolume {
  /** Weekly working sets per muscle group (strength exercises only). */
  setsByMuscle: Partial<Record<MuscleGroup, number>>;
  /** Strength exercises per strength day; null without strength days. */
  exercisesPerDay: Range | null;
  /** Sets per strength exercise; null without strength exercises. */
  setsPerExercise: Range | null;
  /** Days that include a cardio exercise. */
  cardioDays: number;
}

/** Weekly volume of a built routine, as the athlete will actually do it. */
export function routineVolume(routine: BuiltRoutine, catalog: readonly CatalogExercise[]): RoutineVolume {
  const byId = new Map(catalog.map((e) => [e.id, e]));
  const setsByMuscle: Partial<Record<MuscleGroup, number>> = {};
  const perDay: number[] = [];
  const sets: number[] = [];
  let cardioDays = 0;
  for (const day of routine.days) {
    let strength = 0;
    let cardio = false;
    for (const item of day.exercises) {
      const e = byId.get(item.exerciseId);
      if (!e) continue;
      if (e.type === "cardio") {
        cardio = true;
        continue;
      }
      strength++;
      sets.push(item.sets);
      setsByMuscle[e.muscleGroup] = (setsByMuscle[e.muscleGroup] ?? 0) + item.sets;
    }
    if (strength) perDay.push(strength);
    if (cardio) cardioDays++;
  }
  const span = (list: number[]): Range | null => (list.length ? { min: Math.min(...list), max: Math.max(...list) } : null);
  return { setsByMuscle, exercisesPerDay: span(perDay), setsPerExercise: span(sets), cardioDays };
}

/** Prefer low-impact walking (on a treadmill when there is one) for a starter routine. */
function cardioRank(e: CatalogExercise): number {
  const n = normalize(e.name);
  if (n.includes("caminata")) return BODYWEIGHT.has(normalize(e.equipment)) ? 1 : 0;
  if (n.includes("bici") || n.includes("eliptica")) return 2;
  return 3;
}
