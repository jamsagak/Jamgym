import { afterEach, describe, expect, it, vi } from "vitest";
import { CALLBACK_PATH, REQUESTED_SCOPES, appOrigin, redirectUri } from "./config";
import { HealthAuthError, buildConsentUrl, createOAuthState, exchangeCode, refreshAccessToken, verifyOAuthState } from "./oauth";

const SECRET = "test-secret-not-real";
const USER = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-06T12:00:00Z");

describe("oauth state (CSRF)", () => {
  it("accepts only the same user and browser nonce before it expires", () => {
    const { state, nonce } = createOAuthState(USER, NOW, SECRET);
    expect(verifyOAuthState(state, { userId: USER, nonce }, NOW, SECRET)).toBe(true);
    expect(verifyOAuthState(state, { userId: "00000000-0000-4000-8000-000000000002", nonce }, NOW, SECRET)).toBe(false);
    expect(verifyOAuthState(state, { userId: USER, nonce: "other" }, NOW, SECRET)).toBe(false);
    expect(verifyOAuthState(state, { userId: USER, nonce: undefined }, NOW, SECRET)).toBe(false);
    expect(verifyOAuthState(state, { userId: USER, nonce }, new Date(NOW.getTime() + 11 * 60_000), SECRET)).toBe(false);
    expect(verifyOAuthState(state, { userId: USER, nonce }, NOW, "another-secret")).toBe(false);
    expect(verifyOAuthState(`${state}x`, { userId: USER, nonce }, NOW, SECRET)).toBe(false);
    expect(verifyOAuthState(null, { userId: USER, nonce }, NOW, SECRET)).toBe(false);
  });
});

describe("consent URL", () => {
  it("requests only the read scopes, offline access, consent, incremental scopes and the callback", () => {
    const url = new URL(buildConsentUrl({ clientId: "client.apps.googleusercontent.com", redirectUri: "https://gym.example.com/api/health/callback", state: "s" }));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const p = url.searchParams;
    expect(p.get("scope")?.split(" ")).toEqual([
      "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
      "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
      "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
    ]);
    expect(REQUESTED_SCOPES.every((s) => s.endsWith(".readonly"))).toBe(true);
    expect(p.get("access_type")).toBe("offline");
    expect(p.get("prompt")).toBe("consent");
    expect(p.get("include_granted_scopes")).toBe("true");
    expect(p.get("response_type")).toBe("code");
    expect(p.get("redirect_uri")).toBe("https://gym.example.com/api/health/callback");
    expect(p.get("state")).toBe("s");
  });

  it("derives the redirect URI from APP_URL, AUTH_URL or the proxied request", () => {
    const req = (url: string, headers: Record<string, string> = {}) => ({ url, headers: new Headers(headers) });
    expect(appOrigin(req("http://0.0.0.0:3000/x"), { APP_URL: "https://gym.example.com/" })).toBe("https://gym.example.com");
    expect(appOrigin(req("http://0.0.0.0:3000/x"), { AUTH_URL: "https://auth.example.com" })).toBe("https://auth.example.com");
    expect(appOrigin(req("http://0.0.0.0:3000/x", { "x-forwarded-host": "gym.example.com", "x-forwarded-proto": "https" }), {})).toBe(
      "https://gym.example.com",
    );
    expect(appOrigin(req("http://localhost:3000/x"), {})).toBe("http://localhost:3000");
    expect(redirectUri("https://gym.example.com")).toBe(`https://gym.example.com${CALLBACK_PATH}`);
  });
});

describe("token endpoint", () => {
  afterEach(() => vi.unstubAllEnvs());

  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("exchanges the code (form-encoded) and computes the expiry", async () => {
    vi.stubEnv("AUTH_GOOGLE_ID", "client-id");
    vi.stubEnv("AUTH_GOOGLE_SECRET", "client-secret");
    const fetchFn = vi.fn(async () =>
      json(200, { access_token: "at-1", expires_in: 3599, refresh_token: "rt-1", scope: REQUESTED_SCOPES.join(" "), token_type: "Bearer" }),
    );
    const tokens = await exchangeCode("code-1", "https://gym.example.com/api/health/callback", fetchFn as typeof fetch, NOW);
    expect(tokens).toMatchObject({ accessToken: "at-1", refreshToken: "rt-1" });
    expect(tokens.expiresAt.toISOString()).toBe("2026-12-06T12:59:59.000Z");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://oauth2.googleapis.com/token");
    const body = new URLSearchParams(init.body as string);
    expect(Object.fromEntries(body)).toMatchObject({ code: "code-1", grant_type: "authorization_code", client_id: "client-id" });
  });

  it("turns invalid_grant on refresh into HealthAuthError (reconnect)", async () => {
    vi.stubEnv("AUTH_GOOGLE_ID", "client-id");
    vi.stubEnv("AUTH_GOOGLE_SECRET", "client-secret");
    const fetchFn = async () => json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
    await expect(refreshAccessToken("rt", fetchFn as typeof fetch, NOW)).rejects.toBeInstanceOf(HealthAuthError);
    const broken = async () => json(500, { error: "internal_failure" });
    await expect(refreshAccessToken("rt", broken as typeof fetch, NOW)).rejects.not.toBeInstanceOf(HealthAuthError);
  });
});
