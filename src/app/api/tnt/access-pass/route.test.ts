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
const service = vi.hoisted(() => ({ getAccessPass: vi.fn() }));
vi.mock("@/server/tnt/membership", () => ({ getAccessPass: service.getAccessPass }));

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

describe("GET /api/tnt/access-pass", () => {
  beforeEach(() => {
    current.user = USER;
    current.blocked = false;
    service.getAccessPass.mockReset();
  });

  it("answers 401 / 403 without a usable session, never cached, without asking TNT", async () => {
    current.user = null;
    const anonymous = await GET();
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("cache-control")).toContain("no-store");
    current.user = USER;
    current.blocked = true;
    const blocked = await GET();
    expect(blocked.status).toBe(403);
    expect(blocked.headers.get("cache-control")).toContain("no-store");
    expect(service.getAccessPass).not.toHaveBeenCalled();
  });

  it("returns the session user's fresh pass with no-store", async () => {
    const pass = { state: "unavailable", lastKnownStatus: { label: "Activa", tone: "success" } };
    service.getAccessPass.mockResolvedValue(pass);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(await res.json()).toEqual(pass);
    expect(service.getAccessPass).toHaveBeenCalledWith(USER.id);
  });
});
