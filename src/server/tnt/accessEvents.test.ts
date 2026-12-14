import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TntGateway } from "./port";

// The member always comes from the user's own active link (stubbed here; the database path is in tests/integration).
const link = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/server/tnt/links", () => ({ getActiveLink: link.get }));
// A granted entry records the visit date (the database path is in tests/integration/attendance.test.ts).
const visits = vi.hoisted(() => ({ record: vi.fn(), dateOf: vi.fn() }));
vi.mock("@/server/attendance/service", () => ({ recordVisit: visits.record, accessVisitDate: visits.dateOf }));

const {
  ACCESS_EVENT_BUDGET_RETRY_SECONDS,
  ACCESS_EVENT_REUSE_MS,
  ACCESS_EVENT_TNT_CALLS_PER_MINUTE,
  getLatestAccessEvent,
  parseDevAccessScenario,
  resetAccessEventBudget,
} = await import("./accessEvents");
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
    emailLoginChallenge: never,
    resolveStaffByEmail: never,
    trainerMemberLookup: never,
    latestAccessEvent: vi.fn(latestAccessEvent),
    memberPhoto: never,
    getMemberVisits: never,
  };
}

describe("getLatestAccessEvent", () => {
  beforeEach(() => {
    resetAccessEventBudget();
    link.get.mockReset();
    link.get.mockResolvedValue({ userId: USER, tntMemberId: "m-ana", memberCode: "TNT0001" });
    visits.record.mockReset();
    visits.record.mockResolvedValue([]);
    visits.dateOf.mockReset();
    visits.dateOf.mockReturnValue("2026-12-12");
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

  it("a granted entry records that day's visit (date only); denials and errors recording it change nothing", async () => {
    setTntGatewayForTests(gatewayWith(async () => ({ supported: true, event: EVENT })));
    expect(await getLatestAccessEvent(USER)).toEqual({ kind: "answer", body: { supported: true, event: EVENT } });
    expect(visits.dateOf).toHaveBeenCalledWith(EVENT.occurredAt);
    expect(visits.record).toHaveBeenCalledWith(USER, "2026-12-12");

    visits.record.mockClear();
    const denied = { ...EVENT, id: "den_1", outcome: "denied" as const, reason: "Tu membresía está congelada." };
    setTntGatewayForTests(gatewayWith(async () => ({ supported: true, event: denied })));
    expect(await getLatestAccessEvent(USER)).toEqual({ kind: "answer", body: { supported: true, event: denied } });
    expect(visits.record).not.toHaveBeenCalled();

    vi.spyOn(console, "warn").mockImplementation(() => {});
    visits.record.mockRejectedValue(new Error("connection reset"));
    setTntGatewayForTests(gatewayWith(async () => ({ supported: true, event: EVENT })));
    expect(await getLatestAccessEvent(USER)).toEqual({ kind: "answer", body: { supported: true, event: EVENT } });

    // An entry too old to be today's or yesterday's visit is not recorded.
    visits.record.mockClear();
    visits.dateOf.mockReturnValue(null);
    setTntGatewayForTests(gatewayWith(async () => ({ supported: true, event: EVENT })));
    await getLatestAccessEvent(USER);
    expect(visits.record).not.toHaveBeenCalled();
    vi.restoreAllMocks();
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

  it("a database error reading the link → retry later (the poll never gives up on it)", async () => {
    const gateway = gatewayWith(async () => ({ supported: true, event: null }));
    setTntGatewayForTests(gateway);
    link.get.mockRejectedValue(new Error("connection reset"));
    expect(await getLatestAccessEvent(USER)).toEqual({ kind: "retry" });
    expect(gateway.latestAccessEvent).not.toHaveBeenCalled();
  });

  it("shares one TNT call per member: concurrent requests and those within the reuse window cost one call", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      let answer!: (value: { supported: true; event: typeof EVENT }) => void;
      const gateway = gatewayWith(() => new Promise((resolve) => (answer = resolve)));
      setTntGatewayForTests(gateway);
      const first = getLatestAccessEvent(USER);
      const second = getLatestAccessEvent(USER);
      await vi.waitFor(() => expect(gateway.latestAccessEvent).toHaveBeenCalledTimes(1));
      // Still in flight after a slow TNT: later requests wait for the same answer.
      vi.advanceTimersByTime(ACCESS_EVENT_REUSE_MS + 1_000);
      const third = getLatestAccessEvent(USER);
      answer({ supported: true, event: EVENT });
      const expected = { kind: "answer", body: { supported: true, event: EVENT } };
      expect(await Promise.all([first, second, third])).toEqual([expected, expected, expected]);
      expect(gateway.latestAccessEvent).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(ACCESS_EVENT_REUSE_MS - 1);
      expect(await getLatestAccessEvent(USER)).toEqual(expected);
      expect(gateway.latestAccessEvent).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1);
      const next = getLatestAccessEvent(USER);
      await vi.waitFor(() => expect(gateway.latestAccessEvent).toHaveBeenCalledTimes(2));
      answer({ supported: true, event: EVENT });
      expect(await next).toEqual(expected);

      // Another member is never served this member's answer.
      link.get.mockResolvedValue({ userId: "u-2", tntMemberId: "m-bruno", memberCode: "TNT0002" });
      const other = getLatestAccessEvent("u-2");
      await vi.waitFor(() => expect(gateway.latestAccessEvent).toHaveBeenLastCalledWith("m-bruno"));
      answer({ supported: true, event: null } as never);
      expect(await other).toEqual({ kind: "answer", body: { supported: true, event: null } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("never spends more than its share of TNT's rate limit, for all members together (TNT-03)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      expect(ACCESS_EVENT_TNT_CALLS_PER_MINUTE).toBeLessThanOrEqual(300); // at most half of TNT's default 600/min
      const gateway = gatewayWith(async () => ({ supported: true, event: null }));
      setTntGatewayForTests(gateway);
      link.get.mockImplementation(async (userId: string) => ({ userId, tntMemberId: `m-${userId}`, memberCode: "X" }));
      const answer = { kind: "answer", body: { supported: true, event: null } };
      for (let i = 0; i < ACCESS_EVENT_TNT_CALLS_PER_MINUTE; i += 1) {
        expect(await getLatestAccessEvent(`member-${i}`)).toEqual(answer);
      }
      expect(gateway.latestAccessEvent).toHaveBeenCalledTimes(ACCESS_EVENT_TNT_CALLS_PER_MINUTE);
      // The share is used up: the next member is told to wait, and TNT is not called.
      expect(await getLatestAccessEvent("member-late")).toEqual({ kind: "retry", retryAfterSeconds: ACCESS_EVENT_BUDGET_RETRY_SECONDS });
      expect(gateway.latestAccessEvent).toHaveBeenCalledTimes(ACCESS_EVENT_TNT_CALLS_PER_MINUTE);
      // A member whose answer is still being reused is served without a new call.
      expect(await getLatestAccessEvent("member-0")).toEqual(answer);
      // A minute later the share is back.
      vi.advanceTimersByTime(60_000);
      expect(await getLatestAccessEvent("member-late")).toEqual(answer);
      expect(gateway.latestAccessEvent).toHaveBeenCalledTimes(ACCESS_EVENT_TNT_CALLS_PER_MINUTE + 1);
    } finally {
      vi.useRealTimers();
    }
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
  it("maps the demo names to denial scenarios; anything else is none", () => {
    expect(parseDevAccessScenario("denegado")).toBe("denied");
    expect(parseDevAccessScenario("denied")).toBe("denied");
    expect(parseDevAccessScenario("sin-foto")).toBe("photo_required");
    expect(parseDevAccessScenario("foto-vencida")).toBe("photo_expired");
    expect(parseDevAccessScenario("sin-contrato")).toBe("contract_required");
    expect(parseDevAccessScenario("toString")).toBeUndefined();
    expect(parseDevAccessScenario("granted")).toBeUndefined();
    expect(parseDevAccessScenario(null)).toBeUndefined();
    expect(parseDevAccessScenario(undefined)).toBeUndefined();
  });
});
