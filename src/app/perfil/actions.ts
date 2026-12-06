"use server";

/** Admin-only invitation management. The acting user comes from the session. */
import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
import { requireUser } from "@/server/users/currentUser";
import { addInvite, removeInvite, setCoachDisabled } from "@/server/users/service";
import type { ActionResult } from "../actions";

async function run(fn: (actor: Awaited<ReturnType<typeof requireUser>>) => Promise<unknown>): Promise<ActionResult> {
  const actor = await requireUser();
  try {
    await fn(actor);
    revalidatePath("/perfil");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function addInviteAction(email: string): Promise<ActionResult> {
  return run((actor) => addInvite(actor, String(email)));
}

export async function removeInviteAction(inviteId: string): Promise<ActionResult> {
  return run((actor) => removeInvite(actor, String(inviteId)));
}

export async function setCoachDisabledAction(userId: string, disabled: boolean): Promise<ActionResult> {
  return run((actor) => setCoachDisabled(actor, String(userId), Boolean(disabled)));
}
