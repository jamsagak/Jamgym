import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/server/users/service";

// The route reads the user from the session; tests swap in a fake current user.
const current = vi.hoisted(() => ({ user: null as AppUser | null, blocked: false }));
vi.mock("@/server/users/currentUser", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireApiUser: async () => {
      if (!current.user) return { response: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
      if (current.blocked) return { response: NextResponse.json({ error: "membership_inactive", reason: "expired" }, { status: 403 }) };
      return { user: current.user };
    },
  };
});
const service = vi.hoisted(() => ({ latest: vi.fn() }));
vi.mock("@/server/tnt/accessEvents", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/tnt/accessEvents")>()),
  getLatestAccessEvent: service.latest,
}));

// The welcome push itself is covered by the domain and push tests.
const welcomePush = vi.hoisted(() => vi.fn());
vi.mock("@/server/push/accessWelcome", () => ({ queueAccessWelcomePush: welcomePush }));

const { GET } = await import("./route");

const USER: AppUser = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Ana",
  email: "ana@example.com",
  image: null,
  username: "ana",
  isOwner: false,
  isAdmin: false,
  coachAccess: "granted" as const,
};
const EVENT = { id: "den_1", occurredAt: "2026-12-12T07:42:10.000-05:00", outcome: "denied", reason: "Tu membresía está congelada.", gymName: "Sede Uno" };
const get = (query = "") => GET(new Request(`http://localhost/api/access-events/latest${query}`));

describe("GET /api/access-events/latest", () => {
  beforeEach(() => {
    current.user = USER;
    current.blocked = false;
    service.latest.mockReset();
    welcomePush.mockClear();
  });

  it("hands the session user's event to the welcome push (which only sends for a fresh granted scan)", async () => {
    const granted = { ...EVENT, id: "ok_1", outcome: "granted", reason: null };
    service.latest.mockResolvedValue({ kind: "answer", body: { supported: true, event: granted } });
    expect((await get()).status).toBe(200);
    expect(welcomePush).toHaveBeenCalledWith(USER, granted);
    welcomePush.mockClear();
    service.latest.mockResolvedValue({ kind: "answer", body: { supported: true, event: null } });
    await get();
    expect(welcomePush).not.toHaveBeenCalled();
  });

  it("answers 401 / 403 without a usable session, never cached, without asking TNT", async () => {
    current.user = null;
    const anonymous = await get();
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("cache-control")).toContain("no-store");
    current.user = USER;
    current.blocked = true;
    const blocked = await get();
    expect(blocked.status).toBe(403);
    expect(blocked.headers.get("cache-control")).toContain("no-store");
    expect(service.latest).not.toHaveBeenCalled();
  });

  it("returns { supported, event } for the session user, never one from the request, with no-store", async () => {
    service.latest.mockResolvedValue({ kind: "answer", body: { supported: true, event: EVENT } });
    const res = await get("?memberId=m-someone-else&userId=00000000-0000-4000-8000-000000000002");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ supported: true, event: EVENT });
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(service.latest).toHaveBeenCalledWith(USER.id, { devScenario: undefined });
  });

  it("unsupported is a normal 200 answer", async () => {
    service.latest.mockResolvedValue({ kind: "answer", body: { supported: false, event: null } });
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ supported: false, event: null });
  });

  it("TNT unable to answer → 503 (the page polls again)", async () => {
    service.latest.mockResolvedValue({ kind: "retry" });
    const res = await get();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(res.headers.get("retry-after")).toBe("3");
  });

  it("the welcome's TNT share used up → 503 with the longer Retry-After the service asks for", async () => {
    service.latest.mockResolvedValue({ kind: "retry", retryAfterSeconds: 10 });
    const res = await get();
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("10");
  });

  it("passes the development demo flag through (the service only honours it with the fake TNT)", async () => {
    service.latest.mockResolvedValue({ kind: "answer", body: { supported: true, event: null } });
    await get("?demo=denegado");
    expect(service.latest).toHaveBeenCalledWith(USER.id, { devScenario: "denied" });
    await get("?demo=whatever");
    expect(service.latest).toHaveBeenLastCalledWith(USER.id, { devScenario: undefined });
  });
});
