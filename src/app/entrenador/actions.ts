"use server";

/**
 * Trainer workspace actions. The trainer comes from the session and is re-verified
 * (requireTrainer); every member id is re-checked against the trainer's scope in the
 * services, and every change is audited.
 */
import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
import type { TrainerRoutineInput, TrainerTemplateInput } from "@/server/schemas";
import { sendRoutineToMember, updateProposedRoutine, type SendResult } from "@/server/trainer/assignments";
import { requireTrainer } from "@/server/trainer/profiles";
import { requestMeta } from "@/server/trainer/requestMeta";
import { lookupMemberByCode } from "@/server/trainer/scope";
import { createTemplate, deleteTemplate, duplicateTemplate, updateTemplate } from "@/server/trainer/templates";
import { requireUser } from "@/server/users/currentUser";
import type { ActionResult } from "../actions";

/**
 * The session user is resolved outside each action's try/catch so the membership gate's
 * redirect (and /login) is never swallowed into an error message.
 */
const trainer = (user: Awaited<ReturnType<typeof requireUser>>) => requireTrainer(user);

/** Search by member code (TNT decides the scope from the member's plan access). */
export async function lookupMemberAction(code: string): Promise<ActionResult<{ tntMemberId: string }>> {
  const user = await requireUser();
  try {
    const member = await lookupMemberByCode(await trainer(user), String(code ?? ""), await requestMeta());
    revalidatePath("/entrenador");
    return { ok: true, data: { tntMemberId: member.id } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function saveTemplateAction(id: string | null, input: TrainerTemplateInput): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  try {
    const ctx = await trainer(user);
    const saved = id ? (await updateTemplate(ctx, String(id), input), { id: String(id) }) : await createTemplate(ctx, input);
    revalidatePath("/entrenador/plantillas");
    return { ok: true, data: saved };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function duplicateTemplateAction(id: string): Promise<ActionResult<{ id: string }>> {
  const user = await requireUser();
  try {
    const copy = await duplicateTemplate(await trainer(user), String(id ?? ""));
    revalidatePath("/entrenador/plantillas");
    return { ok: true, data: copy };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function deleteTemplateAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await deleteTemplate(await trainer(user), String(id ?? ""));
    revalidatePath("/entrenador/plantillas");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** Sends a routine (from scratch or a tweaked template) to a member: proposed, or pending until they link. */
export async function sendRoutineAction(input: TrainerRoutineInput): Promise<ActionResult<SendResult>> {
  const user = await requireUser();
  try {
    const result = await sendRoutineToMember(await trainer(user), input, await requestMeta());
    revalidatePath("/entrenador", "layout");
    return { ok: true, data: result };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** Edits a routine the trainer proposed that the member has not answered yet. */
export async function updateProposalAction(routineId: string, input: TrainerRoutineInput): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await updateProposedRoutine(await trainer(user), String(routineId ?? ""), input, await requestMeta());
    revalidatePath("/entrenador", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
