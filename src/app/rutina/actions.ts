"use server";

/**
 * Answering a routine a trainer prepared, and managing saved routines (rename, edit a day,
 * delete). Every routine id is checked against the session user.
 */
import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
import { deleteSavedRoutine, renameRoutine, saveOwnRoutineDay } from "@/server/routines/service";
import type { SaveRoutineDayInput } from "@/server/schemas";
import { acceptRoutineProposal, rejectRoutineProposal } from "@/server/trainer/assignments";
import { requireUser } from "@/server/users/currentUser";
import type { ActionResult } from "../actions";

export async function acceptRoutineProposalAction(routineId: string): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await acceptRoutineProposal(user.id, String(routineId ?? ""));
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function rejectRoutineProposalAction(routineId: string): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await rejectRoutineProposal(user.id, String(routineId ?? ""));
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** "Rutinas guardadas" → "Cambiar nombre". The routine id is checked against the session user. */
export async function renameRoutineAction(routineId: string, name: string): Promise<ActionResult<{ name: string }>> {
  const user = await requireUser();
  try {
    const renamed = await renameRoutine(user.id, String(routineId ?? ""), String(name ?? ""));
    revalidatePath("/", "layout");
    return { ok: true, data: { name: renamed.name } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** "Rutinas guardadas" → "Eliminar" (soft delete; never the active routine). */
export async function deleteSavedRoutineAction(routineId: string): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await deleteSavedRoutine(user.id, String(routineId ?? ""));
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** Day editor of a saved routine: saves one day of the person's routine `routineId`. */
export async function saveOwnRoutineDayAction(routineId: string, input: SaveRoutineDayInput): Promise<ActionResult<{ title: string }>> {
  const user = await requireUser();
  try {
    const routine = await saveOwnRoutineDay(user.id, String(routineId ?? ""), input);
    revalidatePath("/", "layout");
    const day = routine.days.find((d) => d.dayOfWeek === input.dayOfWeek);
    if (!day) throw new Error("Saved day missing from the routine");
    return { ok: true, data: { title: day.title } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
