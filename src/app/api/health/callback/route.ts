/**
 * OAuth redirect URI (`<APP_URL>/api/health/callback`): checks the state, exchanges the
 * code, stores the tokens encrypted for the session user and returns to Perfil.
 */
import { NextResponse, type NextRequest } from "next/server";
import { GoogleHealthApi, HealthApiError } from "@/server/health/api";
import { CALLBACK_PATH, HEALTH_DISABLED_STATUS, STATE_COOKIE, appOrigin, isHealthAvailable, isHealthEnabled, redirectUri } from "@/server/health/config";
import { saveHealthConnection } from "@/server/health/connection";
import { exchangeCode, verifyOAuthState } from "@/server/health/oauth";
import { gateRedirectPath } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";

const NOT_LINKED =
  "Tu cuenta de Google no tiene Google Health activado: abre la app Google Health en el celular, inicia sesión y vuelve a sincronizar.";

export async function GET(request: NextRequest) {
  // Turned off by the gym: the route does not exist (no code is ever exchanged).
  if (!isHealthEnabled()) return new NextResponse(null, { status: HEALTH_DISABLED_STATUS });
  const origin = appOrigin(request);
  const back = (result: string) => {
    const response = NextResponse.redirect(new URL(`/perfil?health=${result}#google-health`, origin));
    response.cookies.set(STATE_COOKIE, "", { path: CALLBACK_PATH, maxAge: 0 });
    return response;
  };

  const { user, path } = await gateRedirectPath();
  if (!user) return NextResponse.redirect(new URL(path, origin));
  if (!isHealthAvailable()) return back("unavailable");

  const params = request.nextUrl.searchParams;
  const valid = verifyOAuthState(params.get("state"), { userId: user.id, nonce: request.cookies.get(STATE_COOKIE)?.value });
  if (!valid) return back("invalid");
  if (params.get("error")) return back("denied");
  const code = params.get("code");
  if (!code) return back("invalid");

  try {
    const tokens = await exchangeCode(code, redirectUri(origin));
    // The docs recommend checking the Google Health link right after the exchange.
    let lastError: string | null = null;
    try {
      await new GoogleHealthApi({ get: async () => tokens.accessToken }).identity();
    } catch (error) {
      if (error instanceof HealthApiError && error.reason === "ACCOUNT_NOT_LINKED") lastError = NOT_LINKED;
    }
    await saveHealthConnection(user.id, tokens, lastError);
    return back("connected");
  } catch (error) {
    console.error("[google-health] code exchange failed:", error instanceof Error ? error.message : error);
    return back("error");
  }
}
