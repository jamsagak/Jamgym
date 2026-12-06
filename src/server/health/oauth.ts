/**
 * OAuth 2.0 for the Google Health scopes (web server flow,
 * https://developers.google.com/identity/protocols/oauth2/web-server): consent URL with a
 * signed `state`, code exchange, refresh and revocation. `fetch` is injectable for tests.
 */
import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { tokenSecret } from "@/lib/crypto";
import {
  GOOGLE_AUTH_URL,
  GOOGLE_REVOKE_URL,
  GOOGLE_TOKEN_URL,
  REQUESTED_SCOPES,
  STATE_TTL_SECONDS,
  googleClient,
} from "./config";

export type FetchFn = typeof fetch;

/** The refresh token no longer works (revoked, expired after 7 days in Testing, …): reconnect. */
export class HealthAuthError extends Error {
  constructor(message = "La conexión con Google Health caducó: vuelve a conectarla.") {
    super(message);
    this.name = "HealthAuthError";
  }
}

// ---------------------------------------------------------------------------
// state (CSRF): bound to the signed-in user and to a nonce kept in an httpOnly cookie
// ---------------------------------------------------------------------------

function stateKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "jamgym", "jamgym google health oauth state v1", 32));
}

const sign = (payload: string, secret: string) => createHmac("sha256", stateKey(secret)).update(payload).digest("base64url");

export interface OAuthState {
  state: string;
  /** Goes into the httpOnly cookie; the callback requires both to match. */
  nonce: string;
}

export function createOAuthState(userId: string, now: Date = new Date(), secret: string = tokenSecret()): OAuthState {
  const nonce = randomBytes(16).toString("base64url");
  const expires = Math.floor(now.getTime() / 1000) + STATE_TTL_SECONDS;
  const payload = `${userId}.${nonce}.${expires}`;
  return { state: `${payload}.${sign(payload, secret)}`, nonce };
}

/** True only for an unexpired state signed by us, for this user and this browser's nonce. */
export function verifyOAuthState(
  state: string | null | undefined,
  expected: { userId: string; nonce: string | null | undefined },
  now: Date = new Date(),
  secret: string = tokenSecret(),
): boolean {
  if (!state || !expected.nonce) return false;
  const parts = state.split(".");
  if (parts.length !== 4) return false;
  const [userId, nonce, expires, signature] = parts as [string, string, string, string];
  const expected64 = sign(`${userId}.${nonce}.${expires}`, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected64);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  if (userId !== expected.userId || nonce !== expected.nonce) return false;
  return Number(expires) * 1000 > now.getTime();
}

// ---------------------------------------------------------------------------
// Consent URL, code exchange, refresh, revoke
// ---------------------------------------------------------------------------

export function buildConsentUrl(params: { clientId: string; redirectUri: string; state: string }): string {
  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: "code",
    scope: REQUESTED_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: params.state,
  }).toString();
  return url.toString();
}

export interface TokenResponse {
  accessToken: string;
  /** Absent on refresh responses (the old one keeps working). */
  refreshToken: string | null;
  expiresAt: Date;
  scope: string;
}

interface RawTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

async function tokenRequest(fetchFn: FetchFn, body: Record<string, string>, now: Date): Promise<TokenResponse> {
  let response: Response;
  try {
    response = await fetchFn(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
    });
  } catch (error) {
    throw new Error(`Google token endpoint unreachable: ${(error as Error).message}`);
  }
  const json = (await response.json().catch(() => ({}))) as RawTokenResponse;
  // invalid_grant: revoked, expired (7 days in Testing), unused for 6 months, or a bad code.
  if (json.error === "invalid_grant") {
    throw new HealthAuthError();
  }
  if (!response.ok || !json.access_token) {
    throw new Error(`Google token endpoint error ${response.status}: ${json.error ?? "unknown"}`);
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresAt: new Date(now.getTime() + (json.expires_in ?? 3600) * 1000),
    scope: json.scope ?? "",
  };
}

export function exchangeCode(code: string, redirectUri: string, fetchFn: FetchFn = fetch, now: Date = new Date()): Promise<TokenResponse> {
  const { clientId, clientSecret } = googleClient();
  return tokenRequest(
    fetchFn,
    { code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" },
    now,
  );
}

export function refreshAccessToken(refreshToken: string, fetchFn: FetchFn = fetch, now: Date = new Date()): Promise<TokenResponse> {
  const { clientId, clientSecret } = googleClient();
  return tokenRequest(
    fetchFn,
    { refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token" },
    now,
  );
}

/** Revokes the grant at Google (all scopes of this client). Best effort: false on failure. */
export async function revokeToken(token: string, fetchFn: FetchFn = fetch): Promise<boolean> {
  try {
    const response = await fetchFn(GOOGLE_REVOKE_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
    });
    return response.ok;
  } catch {
    return false;
  }
}
