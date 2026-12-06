"use server";

/** "Registrar peso" (manual weigh-in). The user comes from the session. */
import { revalidatePath } from "next/cache";
import { logBodyWeight } from "@/server/body/service";
import { toUserMessage } from "@/server/errors";
import type { LogBodyWeightInput } from "@/server/schemas";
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
