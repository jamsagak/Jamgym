import { NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/sameOrigin";
import { isPushConfigured } from "@/server/push/config";
import { INVALID_SUBSCRIPTION, subscribeDevice, unsubscribeDevice } from "@/server/push/service";
import { requireApiSignedInUser, requireApiUser } from "@/server/users/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
/** A subscription is well under 2 KB. */
const MAX_BODY_BYTES = 4096;

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) return null;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return null;
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Signed in, same origin and push configured. `anyMember`: also people the membership gate
 * blocks (they may still remove their own device, never add one).
 */
async function guard(request: Request, options: { anyMember?: boolean } = {}) {
  const { user, response } = options.anyMember ? await requireApiSignedInUser() : await requireApiUser();
  if (response) return { response };
  if (!isSameOriginRequest(request)) return { response: NextResponse.json({ error: "forbidden" }, { status: 403, headers: NO_STORE }) };
  if (!isPushConfigured()) return { response: NextResponse.json({ error: "push_disabled" }, { status: 404, headers: NO_STORE }) };
  return { user };
}

/**
 * Stores this device's push subscription for the signed-in person. Body:
 * `{ subscription: PushSubscriptionJSON, previousEndpoint?: string }` (the service worker sends
 * `previousEndpoint` when the browser rotated the subscription, "pushsubscriptionchange").
 */
export async function POST(request: Request) {
  const { user, response } = await guard(request);
  if (response) return response;
  const body = await readJson(request);
  if (!body) return NextResponse.json({ error: "invalid", message: INVALID_SUBSCRIPTION }, { status: 400, headers: NO_STORE });
  try {
    await subscribeDevice(user.id, body.subscription, {
      userAgent: request.headers.get("user-agent"),
      previousEndpoint: typeof body.previousEndpoint === "string" ? body.previousEndpoint : null,
    });
  } catch {
    return NextResponse.json({ error: "invalid", message: INVALID_SUBSCRIPTION }, { status: 400, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

/**
 * Removes this device's subscription (only the signed-in person's own: the endpoint is matched
 * with their id). Body: `{ endpoint: string }`. Allowed for blocked members too, so they can
 * turn pushes off on a phone they no longer want them on.
 */
export async function DELETE(request: Request) {
  const { user, response } = await guard(request, { anyMember: true });
  if (response) return response;
  const body = await readJson(request);
  await unsubscribeDevice(user.id, body?.endpoint);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
