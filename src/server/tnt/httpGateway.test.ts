/**
 * Contract tests of the HTTP TNT adapter against recorded fixtures shaped exactly like
 * the contract (tests/fixtures/tnt). fetch is mocked: no network, no real TNT.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createCircuitBreaker } from "./circuitBreaker";
import { HttpTntGateway, TNT_BASE_PATH, TNT_SECRET_HEADER, tntBaseUrl } from "./httpGateway";
import { DisabledTntGateway, isTntError, TntError, type TntErrorKind } from "./port";

const fixture = (name: string): unknown => JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/tnt", name), "utf8"));

const SECRET = "test-secret-not-real";
const BASE = "http://tnt-api.internal:3000/";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

type Reply = { status: number; body?: unknown; raw?: string } | "network" | "hang";

function mockFetch(replies: Reply[] | ((call: Call) => Reply)) {
  const calls: Call[] = [];
  const queue = Array.isArray(replies) ? [...replies] : null;
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      url: String(url),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {})),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const reply = queue ? (queue.shift() ?? { status: 500 }) : (replies as (c: Call) => Reply)(call);
    if (reply === "network") throw new TypeError("fetch failed");
    if (reply === "hang") {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    }
    return new Response(reply.raw ?? (reply.body === undefined ? "" : JSON.stringify(reply.body)), { status: reply.status });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

function gateway(replies: Reply[] | ((call: Call) => Reply), extra: { timeoutMs?: number; threshold?: number } = {}) {
  const { fn, calls } = mockFetch(replies);
  const logs: string[] = [];
  const g = new HttpTntGateway({
    baseUrl: BASE,
    secret: SECRET,
    fetch: fn,
    timeoutMs: extra.timeoutMs ?? 50,
    retryDelayMs: 1,
    breaker: createCircuitBreaker({ threshold: extra.threshold ?? 5, cooldownMs: 60_000 }),
    log: (m) => logs.push(m),
  });
  return { g, calls, logs };
}

async function expectKind(promise: Promise<unknown>, kind: TntErrorKind) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(TntError);
  expect((error as TntError).kind).toBe(kind);
}

describe("HttpTntGateway: base URL", () => {
  it("calls TNT's documented base URL (`<host>/api/integrations/jamgym/v1`) from the bare host in TNT_API_URL", async () => {
    const { g, calls } = gateway([
      { status: 200, body: fixture("members-resolve-email.200.json") },
      { status: 200, body: fixture("members-summary.200.json") },
    ]);
    await g.resolveMemberByEmail("lucia@example.com");
    await g.getMemberSummary("mbr_000123");
    // Literal URLs (not built from TNT_BASE_PATH): TNT mounts the router under /api.
    expect(calls.map((c) => c.url)).toEqual([
      "http://tnt-api.internal:3000/api/integrations/jamgym/v1/members/resolve-email",
      "http://tnt-api.internal:3000/api/integrations/jamgym/v1/members/mbr_000123/summary",
    ]);
  });

  it("a TNT_API_URL that already ends in /api is not doubled", () => {
    expect(tntBaseUrl("http://tnt-api:3000")).toBe("http://tnt-api:3000/api/integrations/jamgym/v1");
    expect(tntBaseUrl(" http://tnt-api:3000/ ")).toBe("http://tnt-api:3000/api/integrations/jamgym/v1");
    expect(tntBaseUrl("http://tnt-api:3000/api")).toBe("http://tnt-api:3000/api/integrations/jamgym/v1");
    expect(tntBaseUrl("https://tnt.example.com/api/")).toBe("https://tnt.example.com/api/integrations/jamgym/v1");
  });
});

describe("HttpTntGateway: contract (happy paths)", () => {
  it("members/resolve-email: POST with the secret header, parsed member", async () => {
    const { g, calls } = gateway([{ status: 200, body: fixture("members-resolve-email.200.json") }]);
    const member = await g.resolveMemberByEmail("lucia@example.com");
    expect(member).toEqual({
      id: "mbr_000123",
      code: "TNT0123",
      firstName: "Lucía",
      lastInitial: "P",
      status: "active",
      homeGym: { id: "gym_centro", name: "Sede Centro Demo" },
    });
    expect(calls[0]).toMatchObject({
      url: `http://tnt-api.internal:3000${TNT_BASE_PATH}/members/resolve-email`,
      method: "POST",
      body: { email: "lucia@example.com" },
    });
    expect(calls[0]!.headers[TNT_SECRET_HEADER]).toBe(SECRET);
  });

  it("members/:id/summary: GET, full and minimal shapes", async () => {
    const { g, calls } = gateway([
      { status: 200, body: fixture("members-summary.200.json") },
      { status: 200, body: fixture("members-summary-minimal.200.json") },
    ]);
    const full = await g.getMemberSummary("mbr_000123");
    // qrPayload is exactly members.code, verbatim.
    expect(full.access).toEqual({ qrPayload: "TNT0123", qrFormat: "text" });
    expect(full.access.qrPayload).toBe(full.member.code);
    expect(full.membership).toMatchObject({ isCurrent: true, blockReason: "none", current: { accessScope: "selected_gyms" }, scheduled: { accessScope: "single_gym", status: "scheduled" } });
    expect(full.membership.current?.gymNames).toEqual(["Sede Centro Demo", "Sede Norte Demo"]);
    expect(full.freeze).toEqual({ active: false, startsOn: null, resumeOn: null, daysLeftThisMembership: 20 });
    expect(calls[0]).toMatchObject({ method: "GET", url: `http://tnt-api.internal:3000${TNT_BASE_PATH}/members/mbr_000123/summary` });
    const minimal = await g.getMemberSummary("mbr_000456");
    expect(minimal).toMatchObject({ homeGym: null, membership: { isCurrent: false, blockReason: "no_membership", current: null, scheduled: null }, freeze: null });
  });

  it("members/:id/summary: frozen is current; expired and pending payment are not (TNT decides)", async () => {
    const { g } = gateway([
      { status: 200, body: fixture("members-summary-frozen.200.json") },
      { status: 200, body: fixture("members-summary-expired.200.json") },
      { status: 200, body: fixture("members-summary-pending-payment.200.json") },
    ]);
    expect((await g.getMemberSummary("a")).membership).toMatchObject({ isCurrent: true, blockReason: "none", current: { status: "frozen" } });
    expect((await g.getMemberSummary("b")).membership).toMatchObject({ isCurrent: false, blockReason: "expired", current: { status: "expired" } });
    expect((await g.getMemberSummary("c")).membership).toMatchObject({ isCurrent: false, blockReason: "pending_payment", current: null });
  });

  it("members/:id/summary without isCurrent / blockReason (pre-contract TNT) → invalid", async () => {
    const body = fixture("members-summary.200.json") as { membership: Record<string, unknown> };
    const { isCurrent: _i, blockReason: _b, ...membership } = body.membership;
    void _i;
    void _b;
    const { g } = gateway([{ status: 200, body: { ...body, membership } }]);
    await expectKind(g.getMemberSummary("m"), "invalid");
  });

  it("member ids are URL-encoded in paths", async () => {
    const { g, calls } = gateway([{ status: 200, body: fixture("members-summary.200.json") }]);
    await g.getMemberSummary("a/b?c");
    expect(calls[0]!.url).toContain("/members/a%2Fb%3Fc/summary");
  });

  it("link/challenge and link/verify", async () => {
    const { g, calls } = gateway([
      { status: 200, body: fixture("link-challenge.200.json") },
      { status: 200, body: fixture("link-verify.200.json") },
    ]);
    const challenge = await g.requestLinkChallenge({ code: "TNT0123", documentType: "dni", documentNumber: "40404040" });
    expect(challenge).toEqual({ challengeId: "chl_fixture_01", channel: "email", maskedDestination: "l***@example.com", expiresAt: "2026-12-12T15:10:00.000Z" });
    expect(calls[0]!.body).toEqual({ code: "TNT0123", documentType: "dni", documentNumber: "40404040" });
    expect(await g.verifyLinkChallenge({ challengeId: "chl_fixture_01", otp: "123456" })).toEqual({ memberId: "mbr_000123" });
  });

  it("staff/resolve-email and trainer/member-lookup", async () => {
    const { g, calls } = gateway([
      { status: 200, body: fixture("staff-resolve-email.200.json") },
      { status: 200, body: fixture("trainer-member-lookup.200.json") },
    ]);
    expect(await g.resolveStaffByEmail("coach@example.com")).toEqual({
      id: "stf_000042",
      role: "trainer",
      active: true,
      gymIds: ["gym_centro"],
      external: false,
      displayName: "Coach Demo",
    });
    expect(await g.trainerMemberLookup({ staffId: "stf_000042", code: "TNT0123" })).toEqual({
      id: "mbr_000123",
      code: "TNT0123",
      displayName: "Lucía P.",
      homeGymName: "Sede Centro Demo",
      membershipActive: true,
      accessGymNames: ["Sede Centro Demo", "Sede Norte Demo"],
    });
    expect(calls[1]!.body).toEqual({ staffId: "stf_000042", code: "TNT0123" });
  });
});

describe("HttpTntGateway: typed errors", () => {
  it("404 → not_found on every operation", async () => {
    const notFound = { status: 404, body: fixture("error.not-found.json") };
    const { g } = gateway(() => notFound);
    await expectKind(g.resolveMemberByEmail("x@example.com"), "not_found");
    await expectKind(g.getMemberSummary("m"), "not_found");
    await expectKind(g.requestLinkChallenge({ code: "X1", documentType: "dni", documentNumber: "11111111" }), "not_found");
    await expectKind(g.resolveStaffByEmail("x@example.com"), "not_found");
    await expectKind(g.trainerMemberLookup({ staffId: "s", code: "X1" }), "not_found");
  });

  it("429 → rate_limited, 403 → forbidden", async () => {
    const { g } = gateway([
      { status: 429, body: fixture("error.rate-limited.json") },
      { status: 403, body: {} },
    ]);
    await expectKind(g.requestLinkChallenge({ code: "X1", documentType: "dni", documentNumber: "11111111" }), "rate_limited");
    await expectKind(g.trainerMemberLookup({ staffId: "s", code: "X1" }), "forbidden");
  });

  it("no_contact and invalid_or_expired bodies", async () => {
    const { g } = gateway([
      { status: 422, body: fixture("link-challenge.no-contact.json") },
      { status: 200, body: fixture("link-challenge.no-contact.json") },
      { status: 400, body: fixture("link-verify.400.json") },
    ]);
    await expectKind(g.requestLinkChallenge({ code: "X1", documentType: "dni", documentNumber: "11111111" }), "no_contact");
    await expectKind(g.requestLinkChallenge({ code: "X1", documentType: "dni", documentNumber: "11111111" }), "no_contact");
    await expectKind(g.verifyLinkChallenge({ challengeId: "c", otp: "000000" }), "otp_invalid");
  });

  it("unexpected shapes, non-JSON bodies and unmodelled 4xx → invalid (logged without bodies)", async () => {
    const { g, logs } = gateway([
      { status: 200, body: { member: { id: "m" } } },
      { status: 200, raw: "<html>oops</html>" },
      { status: 409, body: {} },
      { status: 200, body: { ...(fixture("members-summary.200.json") as object), access: { qrPayload: "x", qrFormat: "png" } } },
    ]);
    await expectKind(g.resolveMemberByEmail("x@example.com"), "invalid");
    await expectKind(g.resolveStaffByEmail("x@example.com"), "invalid");
    await expectKind(g.trainerMemberLookup({ staffId: "s", code: "X1" }), "invalid");
    await expectKind(g.getMemberSummary("m"), "invalid");
    expect(logs.join("\n")).not.toMatch(/example\.com|qrPayload|TNT0123/);
  });

  it("5xx, 401, network errors and timeouts → unavailable; GETs retry once, POSTs never", async () => {
    const get = gateway([{ status: 503 }, { status: 200, body: fixture("members-summary.200.json") }]);
    expect((await get.g.getMemberSummary("m")).member.id).toBe("mbr_000123");
    expect(get.calls).toHaveLength(2);

    const post = gateway([{ status: 503 }, { status: 200, body: fixture("link-challenge.200.json") }]);
    await expectKind(post.g.requestLinkChallenge({ code: "X1", documentType: "dni", documentNumber: "11111111" }), "unavailable");
    expect(post.calls).toHaveLength(1);

    const net = gateway(["network", "network"]);
    await expectKind(net.g.getMemberSummary("m"), "unavailable");
    expect(net.calls).toHaveLength(2);

    const timeout = gateway(["hang", "hang"], { timeoutMs: 20 });
    await expectKind(timeout.g.getMemberSummary("m"), "unavailable");
    expect(timeout.calls).toHaveLength(2);

    const unauthorized = gateway([{ status: 401 }]);
    await expectKind(unauthorized.g.resolveMemberByEmail("x@example.com"), "unavailable");
  });

  it("the circuit opens after repeated failures and fails fast without calling TNT", async () => {
    const { g, calls } = gateway(() => ({ status: 500 }), { threshold: 3 });
    await expectKind(g.resolveMemberByEmail("x@example.com"), "unavailable");
    await expectKind(g.resolveMemberByEmail("x@example.com"), "unavailable");
    await expectKind(g.resolveMemberByEmail("x@example.com"), "unavailable");
    expect(calls).toHaveLength(3);
    await expectKind(g.getMemberSummary("m"), "unavailable");
    expect(calls).toHaveLength(3);
    expect(g.breaker.state()).toBe("open");
  });

  it("a contract 4xx answer does not count as TNT being down", async () => {
    const { g } = gateway(() => ({ status: 404, body: fixture("error.not-found.json") }), { threshold: 2 });
    for (let i = 0; i < 5; i += 1) await expectKind(g.resolveMemberByEmail("x@example.com"), "not_found");
    expect(g.breaker.state()).toBe("closed");
  });

  it("a 404 without the contract's error body (wrong base URL, routes not deployed, proxy page) → unavailable", async () => {
    for (const reply of [
      { status: 404 },
      { status: 404, raw: "Cannot POST /integrations/jamgym/v1/x" },
      { status: 404, body: { message: "Not Found" } },
      { status: 404, body: { error: "Not Found" } },
      // Contract 404s are exactly {"error":"not_found"}: anything more is not a contract answer.
      { status: 404, body: { error: "not_found", path: "/x" } },
    ]) {
      const { g } = gateway(() => reply, { threshold: 2 });
      await expectKind(g.resolveStaffByEmail("x@example.com"), "unavailable");
      await expectKind(g.resolveMemberByEmail("x@example.com"), "unavailable");
      // Counted as failures: the breaker opens instead of treating TNT as "member not found".
      expect(g.breaker.state()).toBe("open");
    }
    // GETs retry once on it, like any other unavailability.
    const get = gateway([{ status: 404 }, { status: 200, body: fixture("members-summary.200.json") }]);
    expect((await get.g.getMemberSummary("m")).member.id).toBe("mbr_000123");
    expect(get.calls).toHaveLength(2);
  });

  it("errors never carry request data (document number, email, payload)", async () => {
    const { g, logs } = gateway([{ status: 500 }]);
    const error = await g.requestLinkChallenge({ code: "TNT0123", documentType: "dni", documentNumber: "40404040" }).catch((e: Error) => e);
    expect(String((error as Error).message)).not.toContain("40404040");
    expect(JSON.stringify(error)).not.toContain("40404040");
    expect(logs.join("\n")).not.toContain("40404040");
  });
});

describe("isTntError", () => {
  it("recognises TntErrors from another copy of the module (Next.js bundle layers)", () => {
    const foreign = Object.assign(new Error("TNT x: not_found"), { name: "TntError", kind: "not_found" });
    expect(isTntError(foreign)).toBe(true);
    expect(isTntError(foreign, "not_found")).toBe(true);
    expect(isTntError(foreign, "unavailable")).toBe(false);
    expect(isTntError(new Error("x"))).toBe(false);
    expect(isTntError(new TntError("invalid", "op"), "invalid")).toBe(true);
  });
});

describe("DisabledTntGateway", () => {
  it("every call is `disabled`", async () => {
    const g = new DisabledTntGateway();
    await expectKind(g.resolveMemberByEmail(), "disabled");
    await expectKind(g.getMemberSummary(), "disabled");
    await expectKind(g.requestLinkChallenge(), "disabled");
    await expectKind(g.verifyLinkChallenge(), "disabled");
    await expectKind(g.resolveStaffByEmail(), "disabled");
    await expectKind(g.trainerMemberLookup(), "disabled");
  });
});
