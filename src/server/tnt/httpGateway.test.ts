/**
 * Contract tests of the HTTP TNT adapter against recorded fixtures shaped exactly like
 * the contract (tests/fixtures/tnt). fetch is mocked: no network, no real TNT.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createCircuitBreaker } from "./circuitBreaker";
import { HttpTntGateway, safeEtag, sniffImageType, TNT_BASE_PATH, TNT_SECRET_HEADER, tntBaseUrl } from "./httpGateway";
import { DisabledTntGateway, isTntError, TNT_PHOTO_MAX_BYTES, TntError, type TntErrorKind } from "./port";
import { memberSummaryResponse } from "./schemas";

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

describe("HttpTntGateway: access-events/latest", () => {
  it("GET with the secret header; granted, denied and no event", async () => {
    const { g, calls } = gateway([
      { status: 200, body: fixture("access-events-latest.granted.200.json") },
      { status: 200, body: fixture("access-events-latest.denied.200.json") },
      { status: 200, body: fixture("access-events-latest.none.200.json") },
    ]);
    expect(await g.latestAccessEvent("mbr_000123")).toEqual({
      supported: true,
      event: { id: "att_000981", occurredAt: "2026-12-12T07:42:10.000-05:00", outcome: "granted", reason: null, gymName: "Sede Centro Demo" },
    });
    expect(calls[0]).toMatchObject({ method: "GET", url: `http://tnt-api.internal:3000${TNT_BASE_PATH}/members/mbr_000123/access-events/latest` });
    expect(calls[0]!.headers[TNT_SECRET_HEADER]).toBe(SECRET);
    expect(await g.latestAccessEvent("mbr_000123")).toEqual({
      supported: true,
      event: { id: "den_000077", occurredAt: "2026-12-12T07:43:02.000-05:00", outcome: "denied", reason: "Tu membresía está congelada.", gymName: "Sede Norte Demo" },
    });
    expect(await g.latestAccessEvent("mbr_000123")).toEqual({ supported: true, event: null });
  });

  it("keeps only the contract's fields (no QR payload, document or staff data even if TNT sent them)", async () => {
    const granted = fixture("access-events-latest.granted.200.json") as { event: Record<string, unknown> };
    const { g } = gateway([
      {
        status: 200,
        body: { event: { ...granted.event, qrPayload: "TNT0123", documentNumber: "40404040", staffName: "Recepción Demo", photoUrl: "https://example.com/p.jpg" }, member: { code: "TNT0123" } },
      },
    ]);
    const result = await g.latestAccessEvent("m");
    expect(JSON.stringify(result)).not.toMatch(/TNT0123|40404040|Recepción|photo/);
    expect(result).toEqual({ supported: true, event: { id: "att_000981", occurredAt: "2026-12-12T07:42:10.000-05:00", outcome: "granted", reason: null, gymName: "Sede Centro Demo" } });
  });

  it("a reason is kept only on denials, trimmed, and only when it is a short sentence", async () => {
    const denied = (fixture("access-events-latest.denied.200.json") as { event: Record<string, unknown> }).event;
    const { g } = gateway([
      { status: 200, body: { event: { ...denied, outcome: "granted", reason: "Bienvenida" } } },
      { status: 200, body: { event: { ...denied, reason: "  Acércate a recepción.  ", gymName: "  " } } },
      { status: 200, body: { event: { ...denied, reason: "x".repeat(161) } } },
      { status: 200, body: { event: { ...denied, reason: undefined, gymName: undefined } } },
    ]);
    expect((await g.latestAccessEvent("m")) as unknown).toMatchObject({ event: { outcome: "granted", reason: null } });
    expect((await g.latestAccessEvent("m")) as unknown).toMatchObject({ event: { reason: "Acércate a recepción.", gymName: null } });
    expect((await g.latestAccessEvent("m")) as unknown).toMatchObject({ event: { reason: null } });
    expect((await g.latestAccessEvent("m")) as unknown).toMatchObject({ event: { reason: null, gymName: null } });
  });

  it("unexpected shapes → invalid (bad outcome, no offset, missing id)", async () => {
    const granted = (fixture("access-events-latest.granted.200.json") as { event: Record<string, unknown> }).event;
    for (const event of [
      { ...granted, outcome: "voided" },
      { ...granted, occurredAt: "2026-12-12 07:42" },
      { ...granted, occurredAt: "yesterday" },
      { ...granted, id: "" },
    ]) {
      const { g } = gateway([{ status: 200, body: { event } }]);
      await expectKind(g.latestAccessEvent("m"), "invalid");
    }
    const { g } = gateway([{ status: 200, body: {} }]);
    await expectKind(g.latestAccessEvent("m"), "invalid");
  });

  it("unknown member: the contract's 404 → not_found", async () => {
    const { g } = gateway([{ status: 404, body: fixture("error.not-found.json") }]);
    await expectKind(g.latestAccessEvent("nobody"), "not_found");
  });

  it("a TNT without the route (plain 404) → unsupported: not member-not-found, no retry, never trips the breaker", async () => {
    for (const reply of [{ status: 404, raw: "404 Not Found" }, { status: 404 }, { status: 404, body: { message: "Not Found" } }]) {
      const { g, calls } = gateway(() => reply, { threshold: 2 });
      for (let i = 0; i < 5; i += 1) expect(await g.latestAccessEvent("m")).toEqual({ supported: false });
      expect(calls).toHaveLength(5);
      expect(g.breaker.state()).toBe("closed");
    }
  });

  it("5xx and timeouts → unavailable, retried once and counted by the breaker", async () => {
    const retry = gateway([{ status: 503 }, { status: 200, body: fixture("access-events-latest.none.200.json") }]);
    expect(await retry.g.latestAccessEvent("m")).toEqual({ supported: true, event: null });
    expect(retry.calls).toHaveLength(2);

    const down = gateway(() => ({ status: 500 }), { threshold: 2 });
    await expectKind(down.g.latestAccessEvent("m"), "unavailable");
    expect(down.g.breaker.state()).toBe("open");
    await expectKind(down.g.latestAccessEvent("m"), "unavailable");
    expect(down.calls).toHaveLength(2);

    const timeout = gateway(["hang", "hang"], { timeoutMs: 20 });
    await expectKind(timeout.g.latestAccessEvent("m"), "unavailable");
  });

  it("never logs the event (only the operation and the error kind)", async () => {
    const { g, logs } = gateway([{ status: 200, body: { event: { id: "att_1", occurredAt: "nope", outcome: "denied", reason: "Tu membresía está congelada.", gymName: "Sede" } } }, { status: 500 }, { status: 500 }]);
    await expectKind(g.latestAccessEvent("mbr_secret"), "invalid");
    await expectKind(g.latestAccessEvent("mbr_secret"), "unavailable");
    expect(logs.join("\n")).not.toMatch(/att_1|congelada|mbr_secret|Sede/);
  });
});

describe("HttpTntGateway: members/:id/visits", () => {
  it("GET with the secret header and ?from; dates only, sorted and de-duplicated", async () => {
    const { g, calls } = gateway([{ status: 200, body: { visits: ["2026-12-10", "2026-12-01", "2026-12-10"] } }]);
    expect(await g.getMemberVisits("mbr 1", "2026-11-01")).toEqual({ supported: true, visits: ["2026-12-01", "2026-12-10"] });
    expect(calls[0]).toMatchObject({
      method: "GET",
      url: `${BASE.replace(/\/$/, "")}${TNT_BASE_PATH}/members/mbr%201/visits?from=2026-11-01`,
      headers: { [TNT_SECRET_HEADER]: SECRET },
    });
  });

  it("`from` is optional and only sent when it is a plain date", async () => {
    const { g, calls } = gateway(() => ({ status: 200, body: { visits: [] } }));
    expect(await g.getMemberVisits("m")).toEqual({ supported: true, visits: [] });
    await g.getMemberVisits("m", "2026-12-01&x=1");
    expect(calls.map((c) => c.url.split("/members/")[1])).toEqual(["m/visits", "m/visits"]);
  });

  it("keeps only dates: anything else in the body is dropped; times or other shapes → invalid", async () => {
    const extra = gateway([{ status: 200, body: { visits: ["2026-12-01"], qrPayload: "TNT0001", doors: ["d1"] } }]);
    expect(await extra.g.getMemberVisits("m")).toEqual({ supported: true, visits: ["2026-12-01"] });
    for (const body of [{ visits: ["2026-12-01T07:00:00-05:00"] }, { visits: "2026-12-01" }, {}, { visits: [20261201] }]) {
      const { g } = gateway([{ status: 200, body }]);
      await expectKind(g.getMemberVisits("m"), "invalid");
    }
  });

  it("unknown member → not_found; a TNT without the route → unsupported without tripping the breaker", async () => {
    await expectKind(gateway([{ status: 404, body: fixture("error.not-found.json") }]).g.getMemberVisits("nobody"), "not_found");
    const { g, calls } = gateway(() => ({ status: 404, raw: "404 Not Found" }), { threshold: 2 });
    for (let i = 0; i < 4; i += 1) expect(await g.getMemberVisits("m")).toEqual({ supported: false });
    expect(calls).toHaveLength(4);
    expect(g.breaker.state()).toBe("closed");
  });

  it("an invalid `from` (400) → invalid; TNT down → unavailable and counted by the breaker", async () => {
    await expectKind(gateway([{ status: 400, body: { error: "invalid_from" } }]).g.getMemberVisits("m", "2026-02-30"), "invalid");
    const down = gateway(() => ({ status: 503 }), { threshold: 2 });
    await expectKind(down.g.getMemberVisits("m"), "unavailable");
    expect(down.g.breaker.state()).toBe("open");
  });

  it("the disabled gateway rejects with `disabled`", async () => {
    await expectKind(new DisabledTntGateway().getMemberVisits(), "disabled");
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
    await expectKind(g.latestAccessEvent(), "disabled");
    await expectKind(g.memberPhoto(), "disabled");
  });
});

describe("members/:id/summary: optional photo status", () => {
  const base = fixture("members-summary.200.json") as Record<string, unknown>;

  it("absent on an older TNT (backward compatible); null and the contract's statuses pass through", () => {
    expect(memberSummaryResponse.parse(base).photo).toBeUndefined();
    expect(memberSummaryResponse.parse({ ...base, photo: null }).photo).toBeNull();
    const photo = { status: "grace", expiresAt: "2026-06-01T15:00:00.000Z", graceUntil: "2027-01-10T05:00:00.000Z" };
    expect(memberSummaryResponse.parse({ ...base, photo }).photo).toEqual(photo);
    expect(memberSummaryResponse.parse({ ...base, photo: { status: "missing" } }).photo).toEqual({ status: "missing", expiresAt: null, graceUntil: null });
  });

  it("an unexpected photo shape is dropped, never failing the summary; keys and URLs never survive", () => {
    for (const photo of [{ status: "weird" }, { status: "current", expiresAt: "not a date" }, "yes", 3]) {
      const parsed = memberSummaryResponse.parse({ ...base, photo });
      expect(parsed.photo).toBeUndefined();
      expect(parsed.member).toBeTruthy();
    }
    const parsed = memberSummaryResponse.parse({ ...base, photo: { status: "current", expiresAt: null, graceUntil: null, photoKey: "members/1.webp", url: "https://x" } });
    expect(JSON.stringify(parsed)).not.toMatch(/photoKey|members\/1|https:\/\/x/);
  });
});

describe("HttpTntGateway: members/:id/photo", () => {
  /** Synthetic image bytes (magic numbers + filler), never a real photo. */
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
  const WEBP = new Uint8Array([...new TextEncoder().encode("RIFF"), 4, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")]);

  type PhotoReply = { status: number; bytes?: Uint8Array; json?: unknown; raw?: string; headers?: Record<string, string> } | "network";

  function photoGateway(replies: PhotoReply[] | (() => PhotoReply), threshold = 5) {
    const calls: Call[] = [];
    const logs: string[] = [];
    const queue = Array.isArray(replies) ? [...replies] : null;
    const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method ?? "GET", headers: { ...((init?.headers as Record<string, string>) ?? {}) }, body: undefined });
      const reply = queue ? (queue.shift() ?? { status: 500 }) : (replies as () => PhotoReply)();
      if (reply === "network") throw new TypeError("fetch failed");
      const body = reply.bytes ? (reply.bytes as BodyInit) : reply.json !== undefined ? JSON.stringify(reply.json) : (reply.raw ?? null);
      return new Response(reply.status === 304 ? null : body, { status: reply.status, headers: reply.headers });
    });
    const g = new HttpTntGateway({
      baseUrl: BASE,
      secret: SECRET,
      fetch: fn as unknown as typeof fetch,
      timeoutMs: 50,
      retryDelayMs: 1,
      breaker: createCircuitBreaker({ threshold, cooldownMs: 60_000 }),
      log: (m) => logs.push(m),
    });
    return { g, calls, logs };
  }

  it("GET with the secret header; bytes, the detected type and the ETag for each allowed type", async () => {
    for (const [bytes, type] of [
      [PNG, "image/png"],
      [JPEG, "image/jpeg"],
      [WEBP, "image/webp"],
    ] as const) {
      const { g, calls } = photoGateway([{ status: 200, bytes, headers: { "content-type": `${type}; charset=binary`, etag: '"pv-7"' } }]);
      const photo = await g.memberPhoto("mbr 1");
      expect(photo).toEqual({ kind: "photo", bytes, contentType: type, etag: '"pv-7"' });
      expect(calls[0]!.url).toBe(`http://tnt-api.internal:3000${TNT_BASE_PATH}/members/mbr%201/photo`);
      expect(calls[0]!.headers[TNT_SECRET_HEADER]).toBe(SECRET);
    }
  });

  it("passes If-None-Match through and maps 304 to not_modified; unsafe validators are never forwarded", async () => {
    const { g, calls } = photoGateway([{ status: 304, headers: { etag: '"pv-7"' } }, { status: 200, bytes: PNG, headers: { "content-type": "image/png" } }]);
    expect(await g.memberPhoto("m", { ifNoneMatch: '"pv-7"' })).toEqual({ kind: "not_modified", etag: '"pv-7"' });
    expect(calls[0]!.headers["if-none-match"]).toBe('"pv-7"');
    expect(await g.memberPhoto("m", { ifNoneMatch: 'x"\r\ninjected' })).toMatchObject({ kind: "photo", etag: null });
    expect(calls[1]!.headers["if-none-match"]).toBeUndefined();
  });

  it("{\"error\":\"photo_not_found\"} → none; the contract's member 404 → not_found", async () => {
    const none = photoGateway([{ status: 404, json: { error: "photo_not_found" } }]);
    expect(await none.g.memberPhoto("m")).toEqual({ kind: "none" });
    const unknown = photoGateway([{ status: 404, json: { error: "not_found" } }]);
    await expectKind(unknown.g.memberPhoto("m"), "not_found");
  });

  it("an older TNT without the route (non-contract 404) → unsupported: no retry, never trips the breaker", async () => {
    for (const reply of [{ status: 404, raw: "404 Not Found" }, { status: 404 }, { status: 404, json: { message: "Not Found" } }, { status: 404, json: { error: "photo_not_found", extra: 1 } }]) {
      const { g, calls } = photoGateway(() => reply, 2);
      for (let i = 0; i < 4; i += 1) expect(await g.memberPhoto("m")).toEqual({ kind: "unsupported" });
      expect(calls).toHaveLength(4);
      expect(g.breaker.state()).toBe("closed");
    }
  });

  it("a type outside webp/jpeg/png, bytes that are not the declared type, an empty body or more than 2 MB → invalid", async () => {
    const big = new Uint8Array(TNT_PHOTO_MAX_BYTES + 1);
    big.set(PNG);
    const replies: PhotoReply[] = [
      { status: 200, bytes: PNG, headers: { "content-type": "image/svg+xml" } },
      { status: 200, bytes: PNG, headers: { "content-type": "text/html" } },
      { status: 200, bytes: PNG },
      { status: 200, bytes: JPEG, headers: { "content-type": "image/png" } },
      { status: 200, raw: "<svg/>", headers: { "content-type": "image/webp" } },
      { status: 200, bytes: new Uint8Array(0), headers: { "content-type": "image/png" } },
      { status: 200, bytes: big, headers: { "content-type": "image/png" } },
      { status: 200, bytes: PNG, headers: { "content-type": "image/png", "content-length": String(TNT_PHOTO_MAX_BYTES + 10) } },
    ];
    for (const reply of replies) {
      const { g } = photoGateway([reply]);
      await expectKind(g.memberPhoto("m"), "invalid");
    }
  });

  it("5xx and network errors → unavailable, retried once and counted by the breaker", async () => {
    const retry = photoGateway([{ status: 503 }, { status: 200, bytes: PNG, headers: { "content-type": "image/png" } }]);
    expect(await retry.g.memberPhoto("m")).toMatchObject({ kind: "photo" });
    expect(retry.calls).toHaveLength(2);
    const down = photoGateway(() => ({ status: 500 }), 2);
    await expectKind(down.g.memberPhoto("m"), "unavailable");
    expect(down.g.breaker.state()).toBe("open");
    const network = photoGateway(["network", "network"]);
    await expectKind(network.g.memberPhoto("m"), "unavailable");
  });

  it("logs nothing at all (no member id, bytes, types or failures)", async () => {
    const { g, logs } = photoGateway([
      { status: 200, bytes: PNG, headers: { "content-type": "image/gif" } },
      { status: 500 },
      { status: 500 },
      { status: 200, bytes: PNG, headers: { "content-type": "image/png" } },
    ]);
    await expectKind(g.memberPhoto("mbr_secret"), "invalid");
    await expectKind(g.memberPhoto("mbr_secret"), "unavailable");
    await g.memberPhoto("mbr_secret");
    expect(logs).toEqual([]);
  });

  it("sniffImageType and safeEtag", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(WEBP)).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("GIF89a........"))).toBeNull();
    expect(safeEtag('"abc"')).toBe('"abc"');
    expect(safeEtag('W/"abc"')).toBe('W/"abc"');
    expect(safeEtag("abc")).toBeNull();
    expect(safeEtag('"a b"')).toBeNull();
    expect(safeEtag(null)).toBeNull();
  });
});

describe("HttpTntGateway: auth/email-challenge (email sign-in)", () => {
  const challenge = { challengeId: "6f1d2c3b-0a4e-4f5d-8c7b-1a2b3c4d5e6f", channel: "email", maskedDestination: "a***@example.com", expiresAt: "2026-12-13T10:10:00.000Z" };

  it("POSTs only the email with the secret header and returns the challenge", async () => {
    const { g, calls } = gateway([{ status: 200, body: challenge }]);
    expect(await g.emailLoginChallenge("ana@example.com")).toEqual(challenge);
    expect(calls[0]).toMatchObject({ method: "POST", url: `http://tnt-api.internal:3000${TNT_BASE_PATH}/auth/email-challenge`, body: { email: "ana@example.com" } });
    expect(calls[0]!.headers[TNT_SECRET_HEADER]).toBe(SECRET);
  });

  it("an older TNT without the route (404 without the contract body) is `unsupported` and never trips the breaker", async () => {
    const { g, calls, logs } = gateway(() => ({ status: 404, raw: "Cannot POST /api/integrations/jamgym/v1/auth/email-challenge" }), { threshold: 2 });
    for (let i = 0; i < 4; i += 1) await expectKind(g.emailLoginChallenge("ana@example.com"), "unsupported");
    expect(calls).toHaveLength(4);
    expect(g.breaker.state()).toBe("closed");
    expect(logs.join("\n")).not.toContain("ana@example.com");
  });

  it("429 → rate_limited, 400 invalid_email → invalid, 5xx → unavailable (one attempt: a POST is never retried)", async () => {
    await expectKind(gateway([{ status: 429, body: { error: "too_many_requests" } }]).g.emailLoginChallenge("ana@example.com"), "rate_limited");
    await expectKind(gateway([{ status: 400, body: { error: "invalid_email" } }]).g.emailLoginChallenge("bad"), "invalid");
    const down = gateway([{ status: 503 }, { status: 200, body: challenge }]);
    await expectKind(down.g.emailLoginChallenge("ana@example.com"), "unavailable");
    expect(down.calls).toHaveLength(1);
  });

  it("a body outside the contract is `invalid`; errors never carry the email", async () => {
    const { g, logs } = gateway([{ status: 200, body: { challengeId: "x", channel: "sms", maskedDestination: "a***" } }]);
    const error = await g.emailLoginChallenge("ana@example.com").catch((e: Error) => e);
    expect(isTntError(error, "invalid")).toBe(true);
    expect(String((error as Error).message)).not.toContain("ana@example.com");
    expect(logs.join("\n")).not.toContain("ana@example.com");
  });

  it("DisabledTntGateway: `disabled`", async () => {
    await expectKind(new DisabledTntGateway().emailLoginChallenge(), "disabled");
  });
});
