"use server";

/**
 * "Entrenar juntos" actions. The acting user always comes from the session (requireUser);
 * usernames and invite / challenge ids received here are authorized against that user by the services.
 */
import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
import { inviteAnswerSchema } from "@/server/schemas";
import { cancelChallenge, createChallenge, respondChallenge } from "@/server/together/challenges";
import { cancelTrainingInvite, respondTrainingInvite, sendTrainingInvite } from "@/server/together/invites";
import { requireUser } from "@/server/users/currentUser";
import type { ActionResult } from "../actions";

async function run<T>(fn: (userId: string) => Promise<T>): Promise<ActionResult<T>> {
  const user = await requireUser();
  try {
    const data = await fn(user.id);
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function sendTrainingInviteAction(username: string, date: string, time: string, note: string): Promise<ActionResult<{ id: string }>> {
  return run((userId) =>
    sendTrainingInvite(userId, String(username ?? ""), { date: String(date ?? ""), time: String(time ?? ""), note: String(note ?? "") }),
  );
}

export async function respondTrainingInviteAction(inviteId: string, answer: string): Promise<ActionResult> {
  return run(async (userId) => void (await respondTrainingInvite(userId, String(inviteId ?? ""), inviteAnswerSchema.parse(String(answer ?? "")))));
}

export async function cancelTrainingInviteAction(inviteId: string): Promise<ActionResult> {
  return run(async (userId) => void (await cancelTrainingInvite(userId, String(inviteId ?? ""))));
}

export async function createChallengeAction(username: string, weeks: number | string): Promise<ActionResult<{ id: string }>> {
  return run((userId) => createChallenge(userId, String(username ?? ""), Number(weeks)));
}

export async function respondChallengeAction(challengeId: string, answer: string): Promise<ActionResult> {
  return run(async (userId) => void (await respondChallenge(userId, String(challengeId ?? ""), inviteAnswerSchema.parse(String(answer ?? "")))));
}

export async function cancelChallengeAction(challengeId: string): Promise<ActionResult> {
  return run(async (userId) => void (await cancelChallenge(userId, String(challengeId ?? ""))));
}
