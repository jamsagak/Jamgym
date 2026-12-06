import { NextResponse } from "next/server";
import { z } from "zod";
import { COACH_DISABLED_MESSAGE, coachErrorMessage, isCoachEnabled, runCoachTurn } from "@/ai/coach";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Tool loops can take a while.
export const maxDuration = 120;

const bodySchema = z.object({ message: z.string().trim().min(1).max(4000) });

export async function POST(request: Request) {
  let message: string;
  try {
    message = bodySchema.parse(await request.json()).message;
  } catch {
    return NextResponse.json({ error: "Mensaje inválido." }, { status: 400 });
  }

  if (!isCoachEnabled()) {
    return NextResponse.json({ reply: COACH_DISABLED_MESSAGE, achievements: [], aiEnabled: false });
  }

  try {
    const result = await runCoachTurn(message);
    return NextResponse.json({ ...result, aiEnabled: true });
  } catch (error) {
    return NextResponse.json({ reply: coachErrorMessage(error), achievements: [], aiEnabled: true, error: true });
  }
}
