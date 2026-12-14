/**
 * Rules for managing the person's own routines from "Rutinas guardadas": which ones can be
 * deleted (a soft delete), renamed or edited, and how an edited day replaces the stored one.
 * Pure: the server loads the row and applies the answer.
 */
import type { EditableDay } from "./routineEdit";

/** The columns these rules read from a routine row. */
export interface ManagedRoutineState {
  active: boolean;
  /** "accepted" for the person's own routines; trainer proposals are "proposed" / "rejected". */
  status: string;
  archivedAt: Date | null;
}

export const ROUTINE_NOT_FOUND = "Rutina no encontrada.";
export const ACTIVE_ROUTINE_NOT_DELETABLE = "No puedes eliminar tu rutina activa. Usa otra rutina antes de eliminarla.";

/** Plain uuid shape, checked before querying (a malformed id is just "not found"). */
export const ROUTINE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether the person can rename or edit this routine: their own accepted routine that was not
 * deleted. Trainer proposals keep their own flow (accept / reject), so they are left out.
 */
export function isManageable<T extends ManagedRoutineState>(row: T | null | undefined): row is T {
  return !!row && row.status === "accepted" && row.archivedAt === null;
}

/** Why the routine cannot be deleted (a message for the person), or null when it can. */
export function deleteRefusal(row: ManagedRoutineState | null | undefined): string | null {
  if (!isManageable(row)) return ROUTINE_NOT_FOUND;
  if (row.active) return ACTIVE_ROUTINE_NOT_DELETABLE;
  return null;
}

/** Whether a saved routine (inactive, accepted, not deleted) is shown and can be made active. */
export function isSavedRoutine(row: ManagedRoutineState | null | undefined): boolean {
  return isManageable(row) && !row.active;
}

/**
 * The routine's days with `edited` in place of the stored day of the same weekday (order and the
 * other days unchanged), or null when the routine does not train that day.
 */
export function withEditedDay(days: EditableDay[], edited: EditableDay): EditableDay[] | null {
  if (!days.some((d) => d.dayOfWeek === edited.dayOfWeek)) return null;
  return days.map((d) =>
    d.dayOfWeek === edited.dayOfWeek ? { dayOfWeek: d.dayOfWeek, title: edited.title, exercises: edited.exercises } : d,
  );
}
