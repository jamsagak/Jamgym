/**
 * Editing one routine day (replace, remove, reorder, add, sets/rep range, title).
 * Pure and immutable: every operation returns a new day, so the editor can keep an
 * undo history and the server can apply the same operations for the coach.
 */
import type { ExerciseType } from "./types";

export interface DayExercise {
  exerciseId: string;
  sets: number;
  repMin: number;
  repMax: number;
}

export interface EditableDay {
  dayOfWeek: number;
  title: string;
  exercises: DayExercise[];
}

/** Catalog data needed to add or replace an exercise (its own defaults). */
export interface ExerciseDefaults {
  id: string;
  type: ExerciseType;
  repMin: number;
  repMax: number;
  targetSets: number;
}

export const ROUTINE_DAY_LIMITS = {
  minSets: 1,
  maxSets: 10,
  minReps: 1,
  maxReps: 100,
  maxExercises: 15,
  maxTitle: 60,
} as const;

/** A rule of the edit was broken; the message is Spanish and safe to show. */
export class RoutineEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RoutineEditError";
  }
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

function at(day: EditableDay, index: number): DayExercise {
  const e = day.exercises[index];
  if (!e) throw new RoutineEditError("Ese ejercicio no está en este día.");
  return e;
}

function assertNotInDay(day: EditableDay, exerciseId: string, exceptIndex = -1) {
  if (day.exercises.some((e, i) => i !== exceptIndex && e.exerciseId === exerciseId)) {
    throw new RoutineEditError("Ese ejercicio ya está en este día.");
  }
}

/** Sets and rep range an exercise gets when added: its own defaults (cardio is always 1 × 1). */
export function defaultPrescription(e: ExerciseDefaults): Omit<DayExercise, "exerciseId"> {
  if (e.type === "cardio") return { sets: 1, repMin: 1, repMax: 1 };
  const { minSets, maxSets, minReps, maxReps } = ROUTINE_DAY_LIMITS;
  const repMin = clamp(e.repMin, minReps, maxReps);
  return { sets: clamp(e.targetSets, minSets, maxSets), repMin, repMax: clamp(Math.max(e.repMax, repMin), minReps, maxReps) };
}

/**
 * Replaces the exercise at `index`. A strength exercise replaced by another keeps
 * its sets and rep range; a change of type (strength ↔ cardio) takes the new
 * exercise's defaults.
 */
export function replaceExercise(day: EditableDay, index: number, next: ExerciseDefaults, currentType: ExerciseType): EditableDay {
  const current = at(day, index);
  assertNotInDay(day, next.id, index);
  const keep = currentType === next.type && next.type === "strength";
  const prescription = keep ? { sets: current.sets, repMin: current.repMin, repMax: current.repMax } : defaultPrescription(next);
  return { ...day, exercises: day.exercises.map((e, i) => (i === index ? { exerciseId: next.id, ...prescription } : e)) };
}

/** Removes the exercise at `index`; a day keeps at least one exercise. */
export function removeExercise(day: EditableDay, index: number): EditableDay {
  at(day, index);
  if (day.exercises.length <= 1) throw new RoutineEditError("Un día necesita al menos un ejercicio.");
  return { ...day, exercises: day.exercises.filter((_, i) => i !== index) };
}

/** Moves the exercise at `from` to position `to` (clamped to the list). */
export function moveExercise(day: EditableDay, from: number, to: number): EditableDay {
  const moved = at(day, from);
  const target = clamp(to, 0, day.exercises.length - 1);
  if (target === from) return day;
  const rest = day.exercises.filter((_, i) => i !== from);
  return { ...day, exercises: [...rest.slice(0, target), moved, ...rest.slice(target)] };
}

/** Adds an exercise with its own defaults, at `position` (default: the end). */
export function addExercise(day: EditableDay, next: ExerciseDefaults, position = day.exercises.length): EditableDay {
  assertNotInDay(day, next.id);
  if (day.exercises.length >= ROUTINE_DAY_LIMITS.maxExercises) {
    throw new RoutineEditError(`Un día admite como máximo ${ROUTINE_DAY_LIMITS.maxExercises} ejercicios.`);
  }
  const item = { exerciseId: next.id, ...defaultPrescription(next) };
  const target = clamp(position, 0, day.exercises.length);
  return { ...day, exercises: [...day.exercises.slice(0, target), item, ...day.exercises.slice(target)] };
}

/**
 * Changes sets and/or the rep range of the exercise at `index`, within the limits.
 * The range stays valid: raising the minimum above the maximum lifts the maximum,
 * lowering the maximum below the minimum lowers the minimum.
 */
export function updatePrescription(
  day: EditableDay,
  index: number,
  patch: Partial<Pick<DayExercise, "sets" | "repMin" | "repMax">>,
): EditableDay {
  const current = at(day, index);
  const { minSets, maxSets, minReps, maxReps } = ROUTINE_DAY_LIMITS;
  const sets = patch.sets === undefined ? current.sets : clamp(patch.sets, minSets, maxSets);
  let repMin = patch.repMin === undefined ? current.repMin : clamp(patch.repMin, minReps, maxReps);
  let repMax = patch.repMax === undefined ? current.repMax : clamp(patch.repMax, minReps, maxReps);
  if (repMin > repMax) {
    if (patch.repMin !== undefined && patch.repMax === undefined) repMax = repMin;
    else repMin = repMax;
  }
  return { ...day, exercises: day.exercises.map((e, i) => (i === index ? { ...e, sets, repMin, repMax } : e)) };
}

/** Renames the day (kept as typed; validated on save). */
export function renameDay(day: EditableDay, title: string): EditableDay {
  return { ...day, title: title.slice(0, ROUTINE_DAY_LIMITS.maxTitle) };
}

/** Index of an exercise in the day, or an error the athlete/coach can read. */
export function indexOfExercise(day: EditableDay, exerciseId: string): number {
  const index = day.exercises.findIndex((e) => e.exerciseId === exerciseId);
  if (index < 0) throw new RoutineEditError("Ese ejercicio no está en este día.");
  return index;
}

/** Why the day cannot be saved yet, or null when it is valid. */
export function dayProblem(day: EditableDay): string | null {
  if (!day.title.trim()) return "Ponle un nombre al día.";
  if (!day.exercises.length) return "Un día necesita al menos un ejercicio.";
  if (new Set(day.exercises.map((e) => e.exerciseId)).size !== day.exercises.length) return "Hay un ejercicio repetido en el día.";
  return null;
}

/** Whether two days are the same (dirty check for the editor). */
export function sameDay(a: EditableDay, b: EditableDay): boolean {
  return (
    a.title === b.title &&
    a.exercises.length === b.exercises.length &&
    a.exercises.every((e, i) => {
      const o = b.exercises[i]!;
      return e.exerciseId === o.exerciseId && e.sets === o.sets && e.repMin === o.repMin && e.repMax === o.repMax;
    })
  );
}

// ---------------------------------------------------------------------------
// Today-only changes (guided player): replaced or skipped just for one session
// ---------------------------------------------------------------------------

export type SessionChange =
  | { kind: "replace"; fromId: string; fromType: ExerciseType; to: ExerciseDefaults }
  | { kind: "skip"; exerciseId: string };

/** The day's exercises with today's changes applied in order (changes whose exercise is gone are ignored). */
export function applySessionChanges(base: readonly DayExercise[], changes: readonly SessionChange[]): DayExercise[] {
  let day: EditableDay = { dayOfWeek: 0, title: "", exercises: [...base] };
  for (const change of changes) {
    const id = change.kind === "replace" ? change.fromId : change.exerciseId;
    const index = day.exercises.findIndex((e) => e.exerciseId === id);
    if (index < 0) continue;
    day = change.kind === "replace" ? replaceExercise(day, index, change.to, change.fromType) : removeExercise(day, index);
  }
  return day.exercises;
}

/**
 * Adds a today-only replacement of `currentId` by `next`. Replacing an exercise that
 * is itself a replacement updates that change (so it always points at the routine's
 * exercise), and going back to the routine's exercise drops the change.
 */
export function withReplacement(
  changes: readonly SessionChange[],
  currentId: string,
  currentType: ExerciseType,
  next: ExerciseDefaults,
): SessionChange[] {
  const existing = changes.find((c) => c.kind === "replace" && c.to.id === currentId);
  if (existing?.kind === "replace") {
    if (existing.fromId === next.id) return changes.filter((c) => c !== existing);
    return changes.map((c) => (c === existing ? { ...existing, to: next } : c));
  }
  return [...changes, { kind: "replace", fromId: currentId, fromType: currentType, to: next }];
}
