"use server";

/**
 * "Ya pagué, volver a comprobar" / "Volver a comprobar": asks TNT for the membership now and re-evaluates the
 * access gate. Available to blocked members (that is the point); rate limited so a
 * stuck button cannot hammer TNT.
 */
import { revalidatePath } from "next/cache";
import { membershipRecheckMessage } from "@/domain/membershipGate";
import { toUserMessage } from "@/server/errors";
import { createRateLimiter } from "@/server/rateLimit";
import { refreshMembership } from "@/server/tnt/membership";
import { requireSignedInUser } from "@/server/users/currentUser";
import { evaluateMembershipGate } from "@/server/users/membershipGate";
import type { ActionResult } from "../actions";

const recheckLimiter = createRateLimiter({ limit: 6, windowMs: 5 * 60_000 });

/** Tests only. */
export const resetRecheckLimits = async () => recheckLimiter.reset();

export async function recheckMembershipAction(): Promise<ActionResult<{ allowed: boolean; message: string | null }>> {
  const { user } = await requireSignedInUser();
  if (!recheckLimiter.hit(user.id)) {
    return { ok: false, error: "Ya lo comprobamos hace un momento. Espera unos minutos y vuelve a intentarlo." };
  }
  try {
    await refreshMembership(user.id);
    const { decision } = await evaluateMembershipGate(user);
    revalidatePath("/", "layout");
    if (decision.access === "allowed") return { ok: true, data: { allowed: true, message: null } };
    // link_required cannot happen here (the member is linked); the neutral message covers it.
    const reason = decision.access === "blocked" ? decision.reason : "unknown";
    return { ok: true, data: { allowed: false, message: membershipRecheckMessage(reason) } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
