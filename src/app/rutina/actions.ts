"use server";

/** Answering a routine a trainer prepared. The routine id is checked against the session user. */
import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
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
