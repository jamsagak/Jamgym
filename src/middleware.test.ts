import { NextRequest, type NextFetchEvent } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isAuthMisconfigured, isDevLoginEnabled, isOpenAccessMode } from "@/lib/auth";

// next-auth's ESM build does not resolve under vitest; this stand-in runs the middleware's
// session handler as for a visitor without a session cookie.
vi.mock("next-auth", () => ({
  default: () => ({
    auth: (handler: (request: NextRequest & { auth: null }) => Response) => (request: NextRequest) =>
      handler(Object.assign(request, { auth: null })),
  }),
}));

const AUTH_KEYS = ["AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET", "APP_PASSWORD", "AUTH_SECRET", "APP_URL", "AUTH_URL"] as const;

function withoutAuth(nodeEnv: string) {
  vi.stubEnv("NODE_ENV", nodeEnv);
  for (const key of AUTH_KEYS) vi.stubEnv(key, "");
}

async function run(path: string) {
  const { default: middleware } = await import("./middleware");
  const response = await middleware(new NextRequest(`http://localhost:3000${path}`), {} as NextFetchEvent);
  return response as Response;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("auth fails closed (CC-03)", () => {
  it("open access only in development without auth configured", () => {
    expect(isOpenAccessMode({ NODE_ENV: "development" })).toBe(true);
    expect(isOpenAccessMode({ NODE_ENV: "production" })).toBe(false);
    expect(isOpenAccessMode({ NODE_ENV: "test" })).toBe(false);
    expect(isOpenAccessMode({})).toBe(false);
    expect(isOpenAccessMode({ NODE_ENV: "development", APP_PASSWORD: "p" })).toBe(false);
    expect(isDevLoginEnabled({ NODE_ENV: "production" })).toBe(false);
  });

  it("missing auth outside development is a misconfiguration; any auth mode is not", () => {
    expect(isAuthMisconfigured({ NODE_ENV: "production" })).toBe(true);
    expect(isAuthMisconfigured({})).toBe(true);
    expect(isAuthMisconfigured({ NODE_ENV: "development" })).toBe(false);
    expect(isAuthMisconfigured({ NODE_ENV: "production", APP_PASSWORD: "p" })).toBe(false);
    expect(isAuthMisconfigured({ NODE_ENV: "production", AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "s" })).toBe(false);
  });

  it("production without auth env vars answers a maintenance page, never the app", async () => {
    withoutAuth("production");
    for (const path of ["/", "/perfil", "/login", "/entrenador"]) {
      const response = await run(path);
      expect(response.status).toBe(503);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(response.headers.get("x-middleware-next")).toBeNull();
      expect(await response.text()).toContain("Estamos en mantenimiento");
    }
  });

  it("production without auth env vars refuses API routes with a JSON 503", async () => {
    withoutAuth("production");
    for (const path of ["/api/chat", "/api/auth/session", "/api/access-events/latest"]) {
      const response = await run(path);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "service_unavailable" });
    }
  });

  it("development without auth still opens the app (local owner)", async () => {
    withoutAuth("development");
    const response = await run("/perfil");
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("production with auth configured redirects anonymous visitors to /login", async () => {
    withoutAuth("production");
    vi.stubEnv("APP_PASSWORD", "test-password");
    vi.stubEnv("AUTH_SECRET", "test-secret-middleware");
    const response = await run("/perfil");
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/login");
  });
});

describe("middleware matcher (CC-04)", () => {
  async function matches(path: string): Promise<boolean> {
    const { config } = await import("./middleware");
    // The matcher is "/(<regex>)": the same regex Next compiles, anchored to the whole path.
    const source = config.matcher[0]!;
    return new RegExp(`^/${source.slice(1)}$`).test(path);
  }

  it("robots.txt and /.well-known/* are served without the middleware (no login redirect)", async () => {
    expect(await matches("/robots.txt")).toBe(false);
    expect(await matches("/.well-known/assetlinks.json")).toBe(false);
    expect(await matches("/.well-known/apple-app-site-association")).toBe(false);
    expect(await matches("/sw.js")).toBe(false);
  });

  it("the admin demo upload skips it (Next would cut its body at 10 MB); the route checks auth itself", async () => {
    expect(await matches("/api/admin/exercise-media")).toBe(false);
    expect(await matches("/api/admin/exercise-media/")).toBe(false);
    // Only that exact path: anything under it or sharing its prefix keeps the middleware.
    expect(await matches("/api/admin/exercise-media/x")).toBe(true);
    expect(await matches("/api/admin/exercise-media-bulk")).toBe(true);
    expect(await matches("/api/admin/exercise-media.json")).toBe(true);
    expect(await matches("/api/media/00000000-0000-4000-8000-000000000000")).toBe(true);
    expect(await matches("/admin/ejercicios")).toBe(true);
  });

  it("every app page and API route still goes through it", async () => {
    for (const path of ["/", "/perfil", "/api/chat", "/login", "/robots", "/well-known", "/amigos/agregar"]) {
      expect(await matches(path)).toBe(true);
    }
  });
});
