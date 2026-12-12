"use server";

/**
 * Linking the account to TNT (and unlinking). The user always comes from the session.
 * Linking works for people the membership gate holds at "link first" (that is how they
 * get in); unlinking needs full access.
 * The document number is forwarded to TNT and dropped: never stored, logged or returned.
 */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { toUserMessage } from "@/server/errors";
import { cancelOtpChallenge, confirmEmailLink, startOtpChallenge, unlinkTnt, verifyOtpChallenge } from "@/server/tnt/links";
import { LINK_PROMPT_COOKIE } from "@/server/tnt/linkPrompt";
import { refreshMembership } from "@/server/tnt/membership";
import { requireSignedInUser, requireUser } from "@/server/users/currentUser";
import { evaluateMembershipGate, type GateSubject } from "@/server/users/membershipGate";
import type { ActionResult } from "../actions";

/** After linking: whether the membership gate lets the member in now (else the client goes to the blocking screen). */
export interface LinkedResult {
  membershipAllowed: boolean;
}

function refresh() {
  revalidatePath("/", "layout");
}

/**
 * Right after linking: fill the membership cache so Hoy and /membresia open instantly
 * (best effort), then evaluate the access gate with that fresh answer.
 */
async function prefetchMembership(user: GateSubject): Promise<LinkedResult> {
  await refreshMembership(user.id).catch(() => undefined);
  const { decision } = await evaluateMembershipGate(user);
  return { membershipAllowed: decision.access === "allowed" };
}

/** (A) "Sí, soy yo": links the member TNT resolves for the session's email. */
export async function confirmEmailLinkAction(): Promise<ActionResult<LinkedResult>> {
  const { user } = await requireSignedInUser();
  try {
    await confirmEmailLink(user);
    const data = await prefetchMembership(user);
    refresh();
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** "No soy yo" / "Ahora no": no more automatic "¿Eres tú?" on this device. */
export async function dismissLinkPromptAction(): Promise<ActionResult> {
  await requireSignedInUser();
  (await cookies()).set(LINK_PROMPT_COOKIE, "dismissed", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { ok: true, data: undefined };
}

/** (C) Step 1: member code + document → TNT emails a code. Returns only the masked email. */
export async function startOtpChallengeAction(input: {
  code: string;
  documentType: string;
  documentNumber: string;
}): Promise<ActionResult<{ maskedDestination: string }>> {
  const { user } = await requireSignedInUser();
  try {
    const result = await startOtpChallenge(user.id, {
      code: input?.code,
      documentType: input?.documentType,
      documentNumber: input?.documentNumber,
    });
    return { ok: true, data: { maskedDestination: result.maskedDestination } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** (C) Step 2: the 6-digit code. */
export async function verifyOtpChallengeAction(otp: string): Promise<ActionResult<LinkedResult>> {
  const { user } = await requireSignedInUser();
  try {
    await verifyOtpChallenge(user.id, String(otp ?? ""));
    const data = await prefetchMembership(user);
    refresh();
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function cancelOtpChallengeAction(): Promise<ActionResult> {
  const { user } = await requireSignedInUser();
  await cancelOtpChallenge(user.id);
  return { ok: true, data: undefined };
}

/** Perfil → "Desvincular". The client also clears the device's offline QR. */
export async function unlinkTntAction(): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await unlinkTnt(user.id);
    refresh();
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
