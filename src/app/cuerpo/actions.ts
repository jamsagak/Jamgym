"use server";

/** "Registrar peso" (manual weigh-in) and corrections of the history. The user comes from the session. */
import { revalidatePath } from "next/cache";
import { deleteBodyWeight, logBodyWeight, updateBodyWeight } from "@/server/body/service";
import { toUserMessage } from "@/server/errors";
import type { LogBodyWeightInput, UpdateBodyWeightInput } from "@/server/schemas";
import { requireUser } from "@/server/users/currentUser";
import type { ActionResult } from "../actions";

export async function logBodyWeightAction(input: LogBodyWeightInput): Promise<ActionResult<{ weightKg: number }>> {
  const user = await requireUser();
  try {
    const row = await logBodyWeight(user.id, input);
    revalidatePath("/", "layout");
    return { ok: true, data: { weightKg: row.weightKg } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function updateBodyWeightAction(input: UpdateBodyWeightInput): Promise<ActionResult<{ weightKg: number }>> {
  const user = await requireUser();
  try {
    const row = await updateBodyWeight(user.id, input);
    revalidatePath("/", "layout");
    return { ok: true, data: { weightKg: row.weightKg } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function deleteBodyWeightAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await deleteBodyWeight(user.id, String(id ?? ""));
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
