/**
 * The /acceso welcome endpoint against a real Postgres (runs only with TEST_DATABASE_URL;
 * the database is wiped). TNT itself is NEVER called: the real HttpTntGateway talks to an
 * in-memory fake of the contract (GET members/:id/access-events/latest) through a mocked fetch.
 *
 * Covers: the member comes from the session user's own active link (never the request),
 * the response carries only the contract's fields, unlinked / revoked / TNT off / older TNT
 * (plain 404) / unknown member are "unsupported", TNT down is a 503 to poll again, an older
 * TNT never opens the circuit breaker, back-to-back polls share one TNT call per member,
 * and events are never stored or logged.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/server/users/service";
import { createTestUser, truncateTables } from "./helpers";

const session = vi.hoisted(() => ({ user: null as AppUser | null }));
vi.mock("@/server/users/currentUser", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireApiUser: async () => (session.user ? { user: session.user } : { response: NextResponse.json({ error: "No autorizado" }, { status: 401 }) }),
  };
});

const TEST_URL = process.env.TEST_DATABASE_URL;
const SECRET = "test-integration-secret";
const PREFIX = "/api/integrations/jamgym/v1/";

interface FakeEvent {
  id: string;
  occurredAt: string;
  outcome: "granted" | "denied";
  reason: string | null;
  gymName: string | null;
}

const tnt = {
  down: false,
  /** A TNT deployed before the access-events route: Hono's plain 404 for that path. */
  withoutRoute: false,
  calls: [] as string[],
  members: new Map<string, FakeEvent | null>(),
  reset() {
    this.down = false;
    this.withoutRoute = false;
    this.calls = [];
    this.members = new Map([
      ["m-ana", null],
      ["m-beto", null],
    ]);
  },
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

async function fakeTntFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (!url.pathname.startsWith(PREFIX)) return new Response("404 Not Found", { status: 404 });
  const path = url.pathname.slice(PREFIX.length);
  tnt.calls.push(`${init?.method ?? "GET"} ${path}`);
  if ((init?.headers as Record<string, string>)["x-tnt-jamgym-secret"] !== SECRET) return json(401, {});
  if (tnt.down) return json(503, {});
  const match = /^members\/([^/]+)\/access-events\/latest$/.exec(path);
  if (match) {
    if (tnt.withoutRoute) return new Response("404 Not Found", { status: 404 });
    const id = decodeURIComponent(match[1]!);
    if (!tnt.members.has(id)) return json(404, { error: "not_found" });
    const event = tnt.members.get(id)!;
    // Extra fields a careless TNT might add: the app must drop them.
    return json(200, { event: event && { ...event, qrPayload: "TNT0001", documentNumber: "40404040", staffName: "Recepción Demo" } });
  }
  return new Response("404 Not Found", { status: 404 });
}

describe.skipIf(!TEST_URL)("access events: /acceso welcome endpoint (real database, mocked TNT)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let gatewayModule: typeof import("@/server/tnt/gateway");
  let users: typeof import("@/server/users/service");
  let httpGateway: typeof import("@/server/tnt/httpGateway");
  let breaker: typeof import("@/server/tnt/circuitBreaker");
  let route: typeof import("@/app/api/access-events/latest/route");
  let reuseMs: number;
  let gateway: import("@/server/tnt/httpGateway").HttpTntGateway;
  const consoleLines: string[] = [];

  const signInAs = async (id: string) => {
    session.user = users.toAppUser((await users.getUserById(id))!);
  };
  const link = (userId: string, tntMemberId: string, revokedAt: Date | null = null) =>
    db.insert(schema.tntMemberLinks).values({ userId, tntMemberId, memberCode: tntMemberId.toUpperCase(), method: "email", revokedAt });
  const poll = async (query = "") => {
    const res = await route.GET(new Request(`http://localhost/api/access-events/latest${query}`));
    return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as unknown };
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    schema = await import("@/db/schema");
    gatewayModule = await import("@/server/tnt/gateway");
    users = await import("@/server/users/service");
    httpGateway = await import("@/server/tnt/httpGateway");
    breaker = await import("@/server/tnt/circuitBreaker");
    route = await import("@/app/api/access-events/latest/route");
    reuseMs = (await import("@/server/tnt/accessEvents")).ACCESS_EVENT_REUSE_MS;
  });

  /** Moves the clock past the window in which the server reuses a member's last TNT answer. */
  const nextWindow = () => vi.advanceTimersByTime(reuseMs);

  afterAll(async () => {
    gatewayModule?.setTntGatewayForTests(null);
    await closeDb?.();
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    tnt.reset();
    session.user = null;
    consoleLines.length = 0;
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        consoleLines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
      });
    }
    await truncateTables("tnt_membership_cache, tnt_member_links");
    await db.execute(sql.raw("delete from users"));
    gateway = new httpGateway.HttpTntGateway({
      baseUrl: "http://tnt.test",
      secret: SECRET,
      fetch: fakeTntFetch as typeof fetch,
      timeoutMs: 500,
      retryDelayMs: 1,
      breaker: breaker.createCircuitBreaker({ threshold: 2, cooldownMs: 60_000 }),
      log: (m) => consoleLines.push(m),
    });
    gatewayModule.setTntGatewayForTests(gateway);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("the linked member's latest event, only the contract's fields, never HTTP-cached; the request cannot pick another member", async () => {
    const ana = await createTestUser("ana@example.com");
    await createTestUser("beto@example.com").then((beto) => link(beto, "m-beto"));
    await link(ana, "m-ana");
    await signInAs(ana);

    expect(await poll()).toEqual({ status: 200, cache: "private, no-store, max-age=0", body: { supported: true, event: null } });

    const granted: FakeEvent = { id: "att_100", occurredAt: "2026-12-12T07:42:10-05:00", outcome: "granted", reason: null, gymName: "Sede Uno" };
    tnt.members.set("m-ana", granted);
    tnt.members.set("m-beto", { id: "den_200", occurredAt: "2026-12-12T07:43:00-05:00", outcome: "denied", reason: "Tu membresía está congelada.", gymName: "Sede Dos" });
    nextWindow();
    const res = await poll("?memberId=m-beto");
    expect(res).toMatchObject({ status: 200, body: { supported: true, event: granted } });
    expect(JSON.stringify(res.body)).not.toMatch(/TNT0001|40404040|Recepción|den_200/);
    expect(tnt.calls.every((c) => c === "GET members/m-ana/access-events/latest")).toBe(true);
  });

  it("denied events carry TNT's member-facing reason", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    await signInAs(ana);
    tnt.members.set("m-ana", { id: "den_1", occurredAt: "2026-12-12T12:43:00Z", outcome: "denied", reason: "Tu membresía está congelada.", gymName: null });
    expect((await poll()).body).toEqual({
      supported: true,
      event: { id: "den_1", occurredAt: "2026-12-12T12:43:00Z", outcome: "denied", reason: "Tu membresía está congelada.", gymName: null },
    });
  });

  it("unsupported: unlinked, revoked link, TNT off, unknown member; without a session → 401", async () => {
    expect((await poll()).status).toBe(401);

    const ana = await createTestUser("ana@example.com");
    await signInAs(ana);
    const unsupported = { status: 200, cache: "private, no-store, max-age=0", body: { supported: false, event: null } };
    expect(await poll()).toEqual(unsupported);
    await link(ana, "m-ana", new Date());
    expect(await poll()).toEqual(unsupported);
    expect(tnt.calls).toHaveLength(0);

    await link(ana, "m-gone");
    expect(await poll()).toEqual(unsupported);

    gatewayModule.setTntGatewayForTests(new (await import("@/server/tnt/port")).DisabledTntGateway());
    expect(await poll()).toEqual(unsupported);
  });

  it("an older TNT without the route is unsupported and never opens the circuit breaker", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    await signInAs(ana);
    tnt.withoutRoute = true;
    for (let i = 0; i < 4; i += 1) {
      expect((await poll()).body).toEqual({ supported: false, event: null });
      nextWindow();
    }
    expect(gateway.breaker.state()).toBe("closed");
    // No retries on that answer: one call per poll.
    expect(tnt.calls).toHaveLength(4);
  });

  it("TNT down → 503 (poll again), counted by the breaker like any other outage", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    await signInAs(ana);
    tnt.down = true;
    expect(await poll()).toEqual({ status: 503, cache: "private, no-store, max-age=0", body: { error: "unavailable" } });
    expect(gateway.breaker.state()).toBe("open");
    tnt.down = false;
    // Open circuit: fails fast without calling TNT.
    const calls = tnt.calls.length;
    expect((await poll()).status).toBe(503);
    expect(tnt.calls).toHaveLength(calls);
  });

  it("back-to-back polls (extra tabs, a loop) share one TNT call per member until the window passes", async () => {
    const ana = await createTestUser("ana@example.com");
    const beto = await createTestUser("beto@example.com");
    await link(ana, "m-ana");
    await link(beto, "m-beto");
    await signInAs(ana);
    const granted: FakeEvent = { id: "att_1", occurredAt: "2026-12-12T07:42:10-05:00", outcome: "granted", reason: null, gymName: null };
    tnt.members.set("m-ana", granted);
    const answers = await Promise.all(Array.from({ length: 5 }, () => poll()));
    for (let i = 0; i < 5; i += 1) answers.push(await poll());
    for (const a of answers) expect(a).toMatchObject({ status: 200, body: { supported: true, event: granted } });
    expect(tnt.calls).toEqual(["GET members/m-ana/access-events/latest"]);

    // Another member is asked separately and never sees Ana's answer.
    await signInAs(beto);
    expect((await poll()).body).toEqual({ supported: true, event: null });
    expect(tnt.calls).toHaveLength(2);

    await signInAs(ana);
    nextWindow();
    await poll();
    expect(tnt.calls).toHaveLength(3);
  });

  it("events are never stored in the database nor written to the logs", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    await signInAs(ana);
    tnt.members.set("m-ana", { id: "den_secret_77", occurredAt: "2026-12-12T07:43:00-05:00", outcome: "denied", reason: "Tu membresía está congelada.", gymName: "Sede Uno" });
    await poll();
    nextWindow();
    tnt.members.set("m-ana", { id: "att_secret_78", occurredAt: "not-a-date", outcome: "granted", reason: null, gymName: null });
    expect((await poll()).status).toBe(503);

    const tables = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    let dump = "";
    for (const { table_name } of tables) {
      const rows = await db.execute(sql.raw(`select row_to_json(t)::text as j from "${table_name}" t`));
      dump += rows.map((r) => String((r as { j: string }).j)).join("\n");
    }
    expect(dump).not.toMatch(/den_secret_77|att_secret_78|congelada/);
    expect(consoleLines.join("\n")).not.toMatch(/den_secret_77|att_secret_78|congelada|m-ana/);
  });
});
