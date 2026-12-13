import { NextResponse } from "next/server";
import { z } from "zod";
import {
  COACH_NOT_CONFIGURED_ADMIN_MESSAGE,
  COACH_PREMIUM_MESSAGE,
  COACH_TEMPORARILY_UNAVAILABLE_MESSAGE,
  coachErrorMessage,
  isCoachEnabled,
  runCoachTurn,
} from "@/ai/coach";
import { saveChatMessage } from "@/server/coach/chatRepository";
import { reserveCoachTurn } from "@/server/coach/usage";
import { requireApiUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Tool loops can take a while.
export const maxDuration = 120;

const bodySchema = z.object({ message: z.string().trim().min(1).max(4000) });

export async function POST(request: Request) {
  // The user always comes from the session, never from the request body. Members whose
  // membership TNT does not consider current are refused (403) before anything else.
  const { user, response } = await requireApiUser();
  if (response) return response;

  let message: string;
  try {
    message = bodySchema.parse(await request.json()).message;
  } catch {
    return NextResponse.json({ error: "Mensaje inválido." }, { status: 400 });
  }

  if (!isCoachEnabled()) {
    // Configuration details are for admins only; members who have the coach are told it is
    // unavailable (never the upsell) and everyone else gets the premium message.
    const reply = user.isAdmin
      ? COACH_NOT_CONFIGURED_ADMIN_MESSAGE
      : coachEntitled(user)
        ? COACH_TEMPORARILY_UNAVAILABLE_MESSAGE
        : COACH_PREMIUM_MESSAGE;
    return NextResponse.json({ reply, achievements: [], aiEnabled: false });
  }

  // Checks the entitlement and the limits and saves the message in one locked step, so
  // parallel requests cannot get past the daily limit or the spend caps.
  const reservation = await reserveCoachTurn(user, message);
  if (!reservation.allowed) {
    const remaining = reservation.reason === "limit" ? 0 : undefined;
    return NextResponse.json({ reply: reservation.message, achievements: [], aiEnabled: true, limited: reservation.reason, remaining });
  }
  // Messages left today after this one (null for admins: unlimited), for the chat's quota line.
  const remaining = reservation.remaining === null ? null : Math.max(0, reservation.remaining - 1);

  try {
    const result = await runCoachTurn(user, message, { userMessageId: reservation.messageId });
    return NextResponse.json({ ...result, aiEnabled: true, remaining });
  } catch (error) {
    const reply = coachErrorMessage(error, user);
    // Close the turn (the reserved message gets its reply), so the next message is not
    // held back as if this one were still running.
    await saveChatMessage(user.id, "assistant", reply).catch((saveError: unknown) => {
      console.error("[coach] could not save the error reply", saveError);
    });
    return NextResponse.json({ reply, achievements: [], aiEnabled: true, error: true, remaining });
  }
}
