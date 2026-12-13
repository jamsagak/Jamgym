import { NextResponse } from "next/server";
import { getAccessPass } from "@/server/tnt/membership";
import { requireApiUser } from "@/server/users/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Per-person and holds the QR payload: never cached by the browser, a proxy or the service worker. */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };

/**
 * The signed-in member's fresh access pass from TNT, fetched by /acceso after it already
 * shows the QR saved on the device (so a slow or hanging TNT never delays the QR). The
 * member always comes from the session's own TNT link: the request carries no member id.
 */
export async function GET() {
  const { user, response } = await requireApiUser();
  if (response) {
    for (const [name, value] of Object.entries(NO_STORE)) response.headers.set(name, value);
    return response;
  }
  return NextResponse.json(await getAccessPass(user.id), { headers: NO_STORE });
}
