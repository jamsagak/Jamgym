"use server";

import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
import { refreshMembership } from "@/server/tnt/membership";
import { requireUser } from "@/server/users/currentUser";
import type { ActionResult } from "../actions";

/** "Actualizar": asks TNT now. Says whether TNT answered. */
export async function refreshMembershipAction(): Promise<ActionResult<{ updated: boolean }>> {
  const user = await requireUser();
  try {
    const view = await refreshMembership(user.id);
    revalidatePath("/membresia");
    revalidatePath("/");
    return { ok: true, data: { updated: view.state === "ok" && !view.tntUnavailable } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
