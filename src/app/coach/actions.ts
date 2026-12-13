"use server";

import { revalidatePath } from "next/cache";
import { startNewCoachConversation } from "@/server/coach/chatRepository";
import { requireUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";
import type { ActionResult } from "../actions";

/**
 * Coach → "Nueva conversación": the session user's chat and coach context start empty.
 * Only people who can use the coach; the user always comes from the session.
 */
export async function startNewCoachConversationAction(): Promise<ActionResult> {
  const user = await requireUser();
  if (!coachEntitled(user)) return { ok: false, error: "El coach no está activo en tu cuenta." };
  await startNewCoachConversation(user.id);
  revalidatePath("/coach");
  return { ok: true, data: undefined };
}
