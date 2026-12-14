import { NextResponse } from "next/server";
import { queueAccessWelcomePush } from "@/server/push/accessWelcome";
import { getLatestAccessEvent, parseDevAccessScenario } from "@/server/tnt/accessEvents";
import { requireApiUser } from "@/server/users/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Per-person, changes every few seconds: never cached by the browser, a proxy or the service worker. */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };

/**
 * The signed-in member's latest door / check-in event, polled by /acceso for the welcome.
 * The member always comes from the session's own TNT link: the request carries no member
 * id. 200 `{ supported, event }`; 503 when TNT cannot answer right now (poll again).
 * `?demo=denegado` only affects the development fake TNT.
 */
export async function GET(request: Request) {
  const { user, response } = await requireApiUser();
  if (response) {
    for (const [name, value] of Object.entries(NO_STORE)) response.headers.set(name, value);
    return response;
  }
  const devScenario = parseDevAccessScenario(new URL(request.url).searchParams.get("demo"));
  const result = await getLatestAccessEvent(user.id, { devScenario });
  if (result.kind === "retry") {
    const retryAfter = String(result.retryAfterSeconds ?? 3);
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { ...NO_STORE, "Retry-After": retryAfter } });
  }
  const event = result.body.event;
  // A fresh granted scan also reaches the member's phones as a push (vibration and sound,
  // iPhone included). After the response, so the welcome on screen never waits for it.
  if (event) queueAccessWelcomePush(user, event);
  return NextResponse.json(result.body, { headers: NO_STORE });
}
