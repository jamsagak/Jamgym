/**
 * Guided training mode ("Entrenar"): rest timer length, compound detection, the
 * day-specific warm-up and the session duration estimate. Pure functions.
 */
import { normalizeEquipmentName } from "./equipment";
import { restBetweenSets } from "./plan";
import { roundToIncrement } from "./progression";
import type { EquipmentItem, ExerciseType, Goal, MuscleGroup } from "./types";

// ---------------------------------------------------------------------------
// Compound vs isolation
// ---------------------------------------------------------------------------

const COMPOUND_GROUPS: ReadonlySet<MuscleGroup> = new Set(["chest", "back", "legs", "glutes", "shoulders"]);
/** Name fragments of single-joint movements inside the big muscle groups (catalog names use plural/feminine forms, e.g. "Aductores", "Contractora"). */
const ISOLATION_RE =
  /\b(extensi[oó]n|curl|apertura|aperturas|elevaci[oó]n|elevaciones|crunch|plancha|face pull|patada|pull-?over|cruce|contractor(?:a|as|es)?|abductor(?:a|as|es)?|aductor(?:a|as|es)?|pec deck|p[aá]jaros|encogimientos?)\b/i;

export interface ExerciseShape {
  name: string;
  type: ExerciseType;
  muscleGroup: MuscleGroup;
  equipment: string;
}

/** Multi-joint lift (squat, hinge, press, row, pull-up…). Heuristic on muscle group and name. */
export function isCompoundExercise(e: ExerciseShape): boolean {
  if (e.type !== "strength") return false;
  if (!COMPOUND_GROUPS.has(e.muscleGroup)) return false;
  return !ISOLATION_RE.test(e.name);
}

const BODYWEIGHT_EQUIPMENT = new Set(["", "peso corporal", "ninguno", "sin material"]);

export function isBodyweightExercise(e: Pick<ExerciseShape, "equipment">): boolean {
  return BODYWEIGHT_EQUIPMENT.has(normalizeEquipmentName(e.equipment));
}

// ---------------------------------------------------------------------------
// Rest timer
// ---------------------------------------------------------------------------

/**
 * Rest after a set, from the goal's guideline range (strength 2–3 min, hypertrophy
 * 1.5–2 min, other goals 1–1.5 min): compound lifts get the top of the range,
 * isolation work the bottom.
 */
export function restSeconds(goal: Goal, compound: boolean): number {
  const range = restBetweenSets(goal);
  return compound ? range.max : range.min;
}

/**
 * Rest for each exercise of a day, in order. Uses `restSeconds(primary, compound)`,
 * except that with strength as a secondary goal the day's first compound lift (the
 * one programmed at 3–6 reps) rests like strength work.
 */
export function dayRestSeconds(primary: Goal, secondary: readonly Goal[], items: readonly { compound: boolean }[]): number[] {
  const strengthFirst = primary !== "strength" && secondary.includes("strength") ? items.findIndex((i) => i.compound) : -1;
  return items.map((item, index) => restSeconds(index === strengthFirst ? "strength" : primary, item.compound));
}

// ---------------------------------------------------------------------------
// Warm-up
// ---------------------------------------------------------------------------

export interface WarmUpExercise extends ExerciseShape {
  exerciseId: string;
  /** Recommended working weight (null = unknown, the engine says "start"). */
  weightKg: number | null;
  incrementKg: number;
}

export interface WarmUpDrill {
  id: string;
  name: string;
  detail: string;
}

export interface RampUpSet {
  pct: number;
  weightKg: number;
  reps: number;
}

export interface WarmUp {
  cardio: { minutes: number; name: string; detail: string };
  drills: WarmUpDrill[];
  rampUp: { exerciseId: string; exerciseName: string; workingWeightKg: number; sets: RampUpSet[] } | null;
  /** Rough total, used by the duration estimate. */
  minutes: number;
}

const DRILLS: Record<string, WarmUpDrill> = {
  leg_swings: { id: "leg_swings", name: "Balanceos de pierna", detail: "10 por pierna, adelante-atrás y lateral" },
  bw_squats: { id: "bw_squats", name: "Sentadillas sin peso", detail: "10 lentas, bajando todo lo que puedas" },
  hip_circles: { id: "hip_circles", name: "Círculos de cadera", detail: "8 por lado" },
  glute_bridges: { id: "glute_bridges", name: "Puente de glúteo", detail: "12 con pausa arriba" },
  arm_circles: { id: "arm_circles", name: "Círculos de brazos", detail: "10 adelante y 10 atrás" },
  band_pull_aparts: { id: "band_pull_aparts", name: "Pull-aparts con banda", detail: "15 lentos, juntando escápulas" },
  scap_push_ups: { id: "scap_push_ups", name: "Flexiones escapulares", detail: "10, solo moviendo las escápulas" },
  wall_slides: { id: "wall_slides", name: "Deslizamientos en pared", detail: "10, brazos pegados a la pared" },
  cat_cow: { id: "cat_cow", name: "Gato-camello", detail: "8 respiraciones lentas" },
  scap_pulls: { id: "scap_pulls", name: "Retracciones escapulares en barra", detail: "8 colgado, sin doblar los codos" },
  prone_ytw: { id: "prone_ytw", name: "Y-T-W acostado boca abajo", detail: "5 de cada letra" },
  wrist_elbow: { id: "wrist_elbow", name: "Rotaciones de muñecas y codos", detail: "10 por lado" },
  dead_bug: { id: "dead_bug", name: "Dead bug", detail: "8 por lado, lumbar pegada al suelo" },
  ankle_rocks: { id: "ankle_rocks", name: "Movilidad de tobillo", detail: "10 balanceos de rodilla sobre el pie, por lado" },
};

/** Drill ids per muscle group, most specific first. `gym` = bands and a pull-up bar are around. */
function drillsFor(muscle: MuscleGroup, gym: boolean): string[] {
  switch (muscle) {
    case "legs":
      return ["leg_swings", "bw_squats", "hip_circles"];
    case "glutes":
      return ["glute_bridges", "leg_swings", "hip_circles"];
    case "chest":
      return ["arm_circles", "scap_push_ups", gym ? "band_pull_aparts" : "wall_slides"];
    case "shoulders":
      return ["arm_circles", gym ? "band_pull_aparts" : "wall_slides", "scap_push_ups"];
    case "back":
      return ["cat_cow", gym ? "scap_pulls" : "prone_ytw", "arm_circles"];
    case "biceps":
    case "triceps":
      return ["arm_circles", "wrist_elbow"];
    case "core":
      return ["cat_cow", "dead_bug"];
    case "cardio":
      return ["leg_swings", "ankle_rocks"];
  }
}

const RAMP_UP: readonly { pct: number; reps: number }[] = [
  { pct: 0.5, reps: 8 },
  { pct: 0.7, reps: 5 },
  { pct: 0.85, reps: 2 },
];

/**
 * Ramp-up sets towards a working weight: ≈50 % × 8, 70 % × 5, 85 % × 2, rounded to
 * the increment. Sets that round to zero, to the working weight or to a duplicate
 * weight are dropped.
 */
export function rampUpSets(workingWeightKg: number, incrementKg: number): RampUpSet[] {
  if (!(workingWeightKg > 0)) return [];
  const step = incrementKg > 0 ? incrementKg : 2.5;
  const sets: RampUpSet[] = [];
  for (const { pct, reps } of RAMP_UP) {
    const weightKg = roundToIncrement(workingWeightKg * pct, step);
    if (weightKg <= 0 || weightKg >= workingWeightKg) continue;
    if (sets.some((s) => s.weightKg === weightKg)) continue;
    sets.push({ pct, weightKg, reps });
  }
  return sets;
}

/** Gym = machines or a full gym (bands, pull-up bar, cardio machines). Unknown equipment counts as a gym. */
function hasGymEquipment(items: readonly EquipmentItem[] | null): boolean {
  if (!items?.length) return true;
  return items.includes("full_gym") || items.includes("machines");
}

/**
 * Warm-up specific to the day:
 * - ~5 min of light cardio (a machine in a gym, marching / jumping jacks at home);
 * - 2–4 mobility/activation drills for the day's muscle groups, ordered by how many
 *   exercises train each group (so a leg day starts with leg swings and squats);
 * - ramp-up sets for the FIRST compound strength exercise, from its recommended
 *   working weight (skipped when that weight is unknown or it is a bodyweight lift).
 */
export function buildWarmUp(exercises: readonly WarmUpExercise[], equipment: readonly EquipmentItem[] | null): WarmUp {
  const gym = hasGymEquipment(equipment);
  const cardioExercise = exercises.find((e) => e.type === "cardio");
  const cardio = cardioExercise
    ? { minutes: 5, name: `${cardioExercise.name} suave`, detail: "5 min a ritmo cómodo, puedes hablar sin ahogarte" }
    : gym
      ? { minutes: 5, name: "Cardio suave", detail: "5 min en bici, cinta o elíptica a ritmo cómodo" }
      : { minutes: 5, name: "Cardio suave", detail: "5 min de marcha en el sitio o jumping jacks suaves" };

  // Muscle groups by number of exercises (ties keep the routine order).
  const counts = new Map<MuscleGroup, number>();
  for (const e of exercises) counts.set(e.muscleGroup, (counts.get(e.muscleGroup) ?? 0) + 1);
  const groups = [...counts.entries()]
    .filter(([m]) => m !== "cardio" || counts.size === 1)
    .sort((a, b) => b[1] - a[1])
    .map(([m]) => m);

  const ids: string[] = [];
  const add = (id: string | undefined) => {
    if (id && !ids.includes(id) && ids.length < 4) ids.push(id);
  };
  // Main group: two drills; every other group: its top drill; then fill up to 4.
  const lists = groups.map((m) => drillsFor(m, gym));
  const [main = [], ...others] = lists;
  main.slice(0, 2).forEach(add);
  others.forEach((list) => add(list[0]));
  [...main.slice(2), ...others.flatMap((list) => list.slice(1))].forEach(add);
  if (ids.length < 2) ["arm_circles", "leg_swings"].forEach(add);
  const drills = ids.map((id) => DRILLS[id]!);

  const firstCompound = exercises.find((e) => isCompoundExercise(e));
  const rampSets =
    firstCompound && firstCompound.weightKg && !isBodyweightExercise(firstCompound)
      ? rampUpSets(firstCompound.weightKg, firstCompound.incrementKg)
      : [];
  const rampUp =
    firstCompound && rampSets.length
      ? {
          exerciseId: firstCompound.exerciseId,
          exerciseName: firstCompound.name,
          workingWeightKg: firstCompound.weightKg!,
          sets: rampSets,
        }
      : null;

  // ~45 s per drill, ~1 min per ramp-up set (incl. plate changes).
  const minutes = Math.round(cardio.minutes + drills.length * 0.75 + rampSets.length);
  return { cardio, drills, rampUp, minutes };
}

// ---------------------------------------------------------------------------
// Duration estimate
// ---------------------------------------------------------------------------

/** Average time under work per strength set, in seconds. */
export const WORK_SECONDS_PER_SET = 40;

export type DurationItem = { type: "strength"; sets: number; restSec: number } | { type: "cardio"; durationMin: number };

/** Minutes: Σ sets × (work ~40 s + rest) + cardio minutes + warm-up, rounded to the minute. */
export function estimateSessionMinutes(items: readonly DurationItem[], warmUpMinutes: number): number {
  const seconds = items.reduce(
    (sum, item) =>
      sum + (item.type === "strength" ? item.sets * (WORK_SECONDS_PER_SET + item.restSec) : item.durationMin * 60),
    0,
  );
  return Math.round(seconds / 60 + warmUpMinutes);
}

/** Shortest cardio block the plan prescribes when it has to be trimmed to the session length. */
export const MIN_CARDIO_BLOCK_MIN = 5;

/**
 * Minutes of a planned cardio block that fit in the chosen session length once the strength
 * work and warm-up (`otherMinutes`) are done: the planned minutes when they fit (or without a
 * session length), otherwise what is left, never under MIN_CARDIO_BLOCK_MIN.
 */
export function cardioMinutesThatFit(plannedMin: number, sessionMinutes: number | null, otherMinutes: number): number {
  if (!sessionMinutes || sessionMinutes <= 0) return plannedMin;
  return Math.min(plannedMin, Math.max(MIN_CARDIO_BLOCK_MIN, Math.floor(sessionMinutes - otherMinutes)));
}

// ---------------------------------------------------------------------------
// Effort chips
// ---------------------------------------------------------------------------

export const EFFORT_CHIPS = [
  { label: "Fácil", rpe: 6 },
  { label: "Bien", rpe: 8 },
  { label: "Duro", rpe: 9 },
  { label: "Al fallo", rpe: 10 },
] as const;
