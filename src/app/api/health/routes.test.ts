/**
 * Google Health is turned off by the gym: the connect, callback and sync routes answer
 * 404 before touching the session, Google or the database. GOOGLE_HEALTH_ENABLED=true
 * (with the Google OAuth client) turns them back on.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isHealthEnabled } from "@/server/health/config";

const session = vi.hoisted(() => ({ gate: vi.fn(), api: vi.fn() }));
vi.mock("@/server/users/currentUser", () => ({ gateRedirectPath: session.gate, requireApiUser: session.api }));
const sync = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("@/server/health/sync", () => ({ syncGoogleHealth: sync.run }));
vi.mock("@/server/health/connection", () => ({ saveHealthConnection: vi.fn() }));

const connect = await import("./connect/route");
const callback = await import("./callback/route");
const syncRoute = await import("./sync/route");

const get = (path: string) => new NextRequest(`http://localhost:3000${path}`);

describe("Google Health routes", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_HEALTH_ENABLED", "");
    vi.stubEnv("AUTH_GOOGLE_ID", "client-id");
    vi.stubEnv("AUTH_GOOGLE_SECRET", "client-secret");
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("AUTH_URL", "");
    session.gate.mockReset();
    session.api.mockReset();
    sync.run.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("answer 404 while the feature is off, even with the Google client configured", async () => {
    expect((await connect.GET(get("/api/health/connect"))).status).toBe(404);
    expect((await callback.GET(get("/api/health/callback?code=abc&state=xyz"))).status).toBe(404);
    expect((await syncRoute.POST()).status).toBe(404);
    expect(session.gate).not.toHaveBeenCalled();
    expect(session.api).not.toHaveBeenCalled();
    expect(sync.run).not.toHaveBeenCalled();
  });

  it("run again when the gym turns the feature back on", async () => {
    vi.stubEnv("GOOGLE_HEALTH_ENABLED", "true");
    session.gate.mockResolvedValue({ user: null, path: "/login" });
    const res = await connect.GET(get("/api/health/connect"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");

    const { NextResponse } = await import("next/server");
    session.api.mockResolvedValue({ response: NextResponse.json({ error: "No autorizado" }, { status: 401 }) });
    expect((await syncRoute.POST()).status).toBe(401);
  });
});

describe("isHealthEnabled", () => {
  it("needs the explicit opt-in and the Google OAuth client", () => {
    const google = { AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "secret" };
    expect(isHealthEnabled({})).toBe(false);
    expect(isHealthEnabled(google)).toBe(false);
    expect(isHealthEnabled({ GOOGLE_HEALTH_ENABLED: "true" })).toBe(false);
    expect(isHealthEnabled({ ...google, GOOGLE_HEALTH_ENABLED: "TRUE" })).toBe(true);
    expect(isHealthEnabled({ ...google, GOOGLE_HEALTH_ENABLED: "1" })).toBe(false);
  });
});
