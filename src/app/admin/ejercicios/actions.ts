"use server";

/** Exercise library admin (admins only; the services check the role): exercises and categories. */
import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
import { archiveLibraryExercise, createLibraryExercise, restoreLibraryExercise, updateLibraryExercise } from "@/server/exercises/admin";
import { archiveCategory, createCategory, moveCategory, renameCategory } from "@/server/exercises/categories";
import type { AdminExerciseInput } from "@/server/schemas";
import { requireUser } from "@/server/users/currentUser";
import type { ActionResult } from "../../actions";

/** Library changes show everywhere (lists, pickers, Hoy, Rutina, the player). */
const refresh = () => revalidatePath("/", "layout");

async function run<T>(fn: (user: Awaited<ReturnType<typeof requireUser>>) => Promise<T>): Promise<ActionResult<T>> {
  const user = await requireUser();
  try {
    const data = await fn(user);
    refresh();
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** For changes that return nothing. */
async function runVoid(fn: (user: Awaited<ReturnType<typeof requireUser>>) => Promise<unknown>): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await fn(user);
    refresh();
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function createLibraryExerciseAction(input: AdminExerciseInput): Promise<ActionResult<{ id: string }>> {
  return run(async (user) => ({ id: (await createLibraryExercise(user, input)).id }));
}

export async function updateLibraryExerciseAction(id: string, input: AdminExerciseInput): Promise<ActionResult> {
  return runVoid((user) => updateLibraryExercise(user, String(id), input));
}

export async function archiveLibraryExerciseAction(id: string): Promise<ActionResult> {
  return runVoid((user) => archiveLibraryExercise(user, String(id)));
}

export async function restoreLibraryExerciseAction(id: string): Promise<ActionResult> {
  return runVoid((user) => restoreLibraryExercise(user, String(id)));
}

export async function createCategoryAction(input: { name: string; muscleGroup: string }): Promise<ActionResult> {
  return runVoid((user) => createCategory(user, { name: String(input?.name ?? ""), muscleGroup: input?.muscleGroup }));
}

export async function renameCategoryAction(id: string, name: string): Promise<ActionResult> {
  return runVoid((user) => renameCategory(user, { id: String(id), name: String(name ?? "") }));
}

export async function moveCategoryAction(id: string, direction: "up" | "down"): Promise<ActionResult> {
  return runVoid((user) => moveCategory(user, String(id), direction === "up" ? "up" : "down"));
}

export async function archiveCategoryAction(id: string): Promise<ActionResult> {
  return runVoid((user) => archiveCategory(user, String(id)));
}
