/**
 * "Conectar Google Health": starts Google's OAuth consent for the health read scopes.
 * The signed `state` is bound to the session user and to a nonce in an httpOnly cookie.
 */
import { NextResponse, type NextRequest } from "next/server";
import {
  CALLBACK_PATH,
  HEALTH_DISABLED_STATUS,
  STATE_COOKIE,
  STATE_TTL_SECONDS,
  appOrigin,
  googleClient,
  isHealthAvailable,
  isHealthEnabled,
  redirectUri,
} from "@/server/health/config";
import { buildConsentUrl, createOAuthState } from "@/server/health/oauth";
import { gateRedirectPath } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  // Turned off by the gym: the route does not exist.
  if (!isHealthEnabled()) return new NextResponse(null, { status: HEALTH_DISABLED_STATUS });
  const { user, path } = await gateRedirectPath();
  const origin = appOrigin(request);
  if (!user) return NextResponse.redirect(new URL(path, origin));
  if (!isHealthAvailable()) return NextResponse.redirect(new URL("/perfil?health=unavailable#google-health", origin));

  const { state, nonce } = createOAuthState(user.id);
  const url = buildConsentUrl({ clientId: googleClient().clientId, redirectUri: redirectUri(origin), state });
  const response = NextResponse.redirect(url);
  response.cookies.set(STATE_COOKIE, nonce, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    path: CALLBACK_PATH,
    maxAge: STATE_TTL_SECONDS,
  });
  return response;
}
