import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TntGateway } from "./port";

// The member always comes from the user's own active link (stubbed here; the database path is in tests/integration).
const link = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/server/tnt/links", () => ({ getActiveLink: link.get }));

const { getLatestAccessEvent, parseDevAccessScenario } = await import("./accessEvents");
const { setTntGatewayForTests } = await import("./gateway");
const { DevFakeTntGateway } = await import("./devFakeGateway");
const { DisabledTntGateway, TntError } = await import("./port");

const USER = "00000000-0000-4000-8000-000000000001";
const EVENT = { id: "att_1", occurredAt: "2026-12-12T07:42:10.000-05:00", outcome: "granted" as const, reason: null, gymName: "Sede Uno" };

function gatewayWith(latestAccessEvent: TntGateway["latestAccessEvent"]): TntGateway {
  const never = () => Promise.reject(new Error("not used"));
  return {
    kind: "test",
    resolveMemberByEmail: never,
    getMemberSummary: never,
    requestLinkChallenge: never,
    verifyLinkChallenge: never,
    resolveStaffByEmail: never,
    trainerMemberLookup: never,
    latestAccessEvent: vi.fn(latestAccessEvent),
  };
}

describe("getLatestAccessEvent", () => {
  beforeEach(() => {
    link.get.mockReset();
    link.get.mockResolvedValue({ userId: USER, tntMemberId: "m-ana", memberCode: "TNT0001" });
  });
  afterEach(() => setTntGatewayForTests(null));

  it("asks TNT for the linked member (never a client-supplied id) and returns only the contract's fields", async () => {
    const gateway = gatewayWith(async () => ({ supported: true, event: { ...EVENT, qrPayload: "TNT0001", staffName: "Recepción" } as typeof EVENT }));
    setTntGatewayForTests(gateway);
    const result = await getLatestAccessEvent(USER);
    expect(result).toEqual({ kind: "answer", body: { supported: true, event: EVENT } });
    expect(JSON.stringify(result)).not.toMatch(/TNT0001|Recepción/);
    expect(link.get).toHaveBeenCalledWith(USER);
    expect(gateway.latestAccessEvent).toHaveBeenCalledWith("m-ana");
  });

  it("no event in the last 12 hours → supported with a null event", async () => {
    setTntGatewayForTests(gatewayWith(async () => ({ supported: true, event: null })));
    expect(await getLatestAccessEvent(USER)).toEqual({ kind: "answer", body: { supported: true, event: null } });
  });

  it("unsupported: TNT off, unlinked, older TNT, unknown member", async () => {
    const unsupported = { kind: "answer", body: { supported: false, event: null } };
    setTntGatewayForTests(new DisabledTntGateway());
    expect(await getLatestAccessEvent(USER)).toEqual(unsupported);

    const gateway = gatewayWith(async () => ({ supported: false }));
    setTntGatewayForTests(gateway);
    expect(await getLatestAccessEvent(USER)).toEqual(unsupported);

    link.get.mockResolvedValue(null);
    expect(await getLatestAccessEvent(USER)).toEqual(unsupported);
    expect(gateway.latestAccessEvent).toHaveBeenCalledTimes(1);

    link.get.mockResolvedValue({ userId: USER, tntMemberId: "m-gone", memberCode: "X" });
    setTntGatewayForTests(gatewayWith(() => Promise.reject(new TntError("not_found", "access-events/latest", 404))));
    expect(await getLatestAccessEvent(USER)).toEqual(unsupported);
  });

  it("TNT down, rate limited or answering nonsense → retry later (never a fake 'no event')", async () => {
    for (const kind of ["unavailable", "rate_limited", "invalid", "forbidden"] as const) {
      setTntGatewayForTests(gatewayWith(() => Promise.reject(new TntError(kind, "access-events/latest"))));
      expect(await getLatestAccessEvent(USER)).toEqual({ kind: "retry" });
    }
    setTntGatewayForTests(gatewayWith(() => Promise.reject(new TypeError("boom"))));
    expect(await getLatestAccessEvent(USER)).toEqual({ kind: "retry" });
  });

  it("the demo scenario reaches only the development fake", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const fake = new DevFakeTntGateway();
    const spy = vi.spyOn(fake, "latestAccessEvent");
    link.get.mockResolvedValue({ userId: USER, tntMemberId: "demo-member-1001", memberCode: "TNT1001" });
    setTntGatewayForTests(fake);
    await getLatestAccessEvent(USER, { devScenario: "denied" });
    expect(spy).toHaveBeenCalledWith("demo-member-1001", "denied");

    const real = gatewayWith(async () => ({ supported: true, event: null }));
    setTntGatewayForTests(real);
    await getLatestAccessEvent(USER, { devScenario: "denied" });
    expect(real.latestAccessEvent).toHaveBeenCalledWith("demo-member-1001");
    vi.unstubAllEnvs();
  });
});

describe("parseDevAccessScenario", () => {
  it("only `denegado` / `denied`", () => {
    expect(parseDevAccessScenario("denegado")).toBe("denied");
    expect(parseDevAccessScenario("denied")).toBe("denied");
    expect(parseDevAccessScenario("granted")).toBeUndefined();
    expect(parseDevAccessScenario(null)).toBeUndefined();
    expect(parseDevAccessScenario(undefined)).toBeUndefined();
  });
});
