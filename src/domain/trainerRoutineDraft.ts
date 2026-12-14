/**
 * "Editar rutina" on a member's card (trainer side): the routine editor opens prefilled with
 * the member's current routine (same name, days, exercises, sets, rep ranges and order), or
 * with this trainer's unanswered proposal when there is one, so a second proposal is never
 * created next to it. Pure: no I/O.
 */
import type { EditableDay } from "./routineEdit";

/** A routine day as stored (or as a view with names): only the editable fields are kept. */
export interface RoutineDaySource {
  dayOfWeek: number;
  title: string;
  exercises: readonly { exerciseId: string; sets: number; repMin: number; repMax: number; exerciseName?: string }[];
}

/** The member's routine as editable days: sorted by weekday, exercises in their order, nothing else copied. */
export function routineToDraftDays(days: readonly RoutineDaySource[]): EditableDay[] {
  return [...days]
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
    .map((d) => ({
      dayOfWeek: d.dayOfWeek,
      title: d.title,
      exercises: d.exercises.map((e) => ({ exerciseId: e.exerciseId, sets: e.sets, repMin: e.repMin, repMax: e.repMax })),
    }));
}

/** Exercise names of a routine view, by id (the editor shows them for exercises outside its catalog). */
export function exerciseNamesOf(days: readonly RoutineDaySource[]): Record<string, string> {
  const names: Record<string, string> = {};
  for (const d of days) for (const e of d.exercises) if (e.exerciseName) names[e.exerciseId] = e.exerciseName;
  return names;
}

/** What "Editar rutina" opens for a trainer. */
export type RoutineEditTarget = { kind: "proposal"; id: string; name: string } | { kind: "active" } | null;

/**
 * This trainer's newest unanswered proposal when there is one (it is edited, not duplicated),
 * else the member's active routine, else nothing to edit. `sent` is newest first.
 */
export function routineEditTarget(sent: readonly { id: string; name: string; status: string }[], hasActiveRoutine: boolean): RoutineEditTarget {
  const proposal = sent.find((r) => r.status === "proposed");
  if (proposal) return { kind: "proposal", id: proposal.id, name: proposal.name };
  return hasActiveRoutine ? { kind: "active" } : null;
}
