/**
 * The member's own TNT photo (GET /api/tnt/photo) and Perfil's photo status, against a real
 * Postgres (runs only with TEST_DATABASE_URL; the database is wiped). TNT itself is NEVER
 * called: the real HttpTntGateway talks to an in-memory fake of the contract through a mocked
 * fetch. The images are synthetic bytes (magic numbers + filler), never a real photo.
 *
 * Covers: self only (the member comes from the session's own link, never the request),
 * private no-store headers, ETag / 304 pass-through, no photo / unlinked / revoked / TNT off /
 * older TNT / unknown member → 404, TNT down → 503, the breaker untouched by an older TNT,
 * and the photo is never stored nor logged.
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

/** A synthetic PNG-looking body: the PNG signature plus a marker that must never be stored or logged. */
const photoBytes = (marker: string) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode(marker)]);

interface FakeMember {
  photo: Uint8Array | null;
  version: number;
  status: { status: string; expiresAt: string | null; graceUntil: string | null } | undefined;
}

const tnt = {
  down: false,
  /** A TNT deployed before the photo route: a plain 404 for that path, and no `photo` in summaries. */
  withoutRoute: false,
  calls: [] as string[],
  members: new Map<string, FakeMember>(),
  reset() {
    this.down = false;
    this.withoutRoute = false;
    this.calls = [];
    this.members = new Map([
      ["m-ana", { photo: photoBytes("SECRET_PHOTO_ANA"), version: 3, status: { status: "current", expiresAt: "2027-06-12T15:00:00.000Z", graceUntil: null } }],
      ["m-beto", { photo: photoBytes("SECRET_PHOTO_BETO"), version: 1, status: { status: "expired", expiresAt: "2026-11-02T15:00:00.000Z", graceUntil: null } }],
      ["m-carla", { photo: null, version: 0, status: { status: "missing", expiresAt: null, graceUntil: null } }],
    ]);
  },
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function summaryOf(id: string, m: FakeMember) {
  return {
    member: { id, code: id.toUpperCase(), displayName: "Socia D.", status: "active" },
    homeGym: null,
    membership: { isCurrent: true, blockReason: "none", current: null, scheduled: null },
    freeze: null,
    access: { qrPayload: id.toUpperCase(), qrFormat: "text" },
    ...(tnt.withoutRoute ? {} : { photo: m.status ?? null }),
  };
}

async function fakeTntFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (!url.pathname.startsWith(PREFIX)) return new Response("404 Not Found", { status: 404 });
  const path = url.pathname.slice(PREFIX.length);
  tnt.calls.push(`GET ${path}`);
  const headers = (init?.headers as Record<string, string>) ?? {};
  if (headers["x-tnt-jamgym-secret"] !== SECRET) return json(401, {});
  if (tnt.down) return json(503, {});
  const photo = /^members\/([^/]+)\/photo$/.exec(path);
  if (photo) {
    if (tnt.withoutRoute) return new Response("404 Not Found", { status: 404 });
    const m = tnt.members.get(decodeURIComponent(photo[1]!));
    if (!m) return json(404, { error: "not_found" });
    if (!m.photo) return json(404, { error: "photo_not_found" });
    const etag = `"pv-${m.version}"`;
    if (headers["if-none-match"] === etag) return new Response(null, { status: 304, headers: { etag } });
    return new Response(m.photo as BodyInit, { status: 200, headers: { "content-type": "image/png", etag, "cache-control": "no-store" } });
  }
  const summary = /^members\/([^/]+)\/summary$/.exec(path);
  if (summary) {
    const id = decodeURIComponent(summary[1]!);
    const m = tnt.members.get(id);
    return m ? json(200, summaryOf(id, m)) : json(404, { error: "not_found" });
  }
  return new Response("404 Not Found", { status: 404 });
}

describe.skipIf(!TEST_URL)("TNT photo: own photo route and Perfil status (real database, mocked TNT)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let gatewayModule: typeof import("@/server/tnt/gateway");
  let users: typeof import("@/server/users/service");
  let photoService: typeof import("@/server/tnt/photo");
  let route: typeof import("@/app/api/tnt/photo/route");
  let gateway: import("@/server/tnt/httpGateway").HttpTntGateway;
  const consoleLines: string[] = [];

  const signInAs = async (id: string) => {
    session.user = users.toAppUser((await users.getUserById(id))!);
  };
  const link = (userId: string, tntMemberId: string, revokedAt: Date | null = null) =>
    db.insert(schema.tntMemberLinks).values({ userId, tntMemberId, memberCode: tntMemberId.toUpperCase(), method: "email", revokedAt });
  const get = async (query = "", headers: Record<string, string> = {}) => {
    const res = await route.GET(new Request(`http://localhost/api/tnt/photo${query}`, { headers }));
    return { res, bytes: new Uint8Array(await res.arrayBuffer()) };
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
    photoService = await import("@/server/tnt/photo");
    route = await import("@/app/api/tnt/photo/route");
  });

  afterAll(async () => {
    gatewayModule?.setTntGatewayForTests(null);
    await closeDb?.();
  });

  beforeEach(async () => {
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
    const { HttpTntGateway } = await import("@/server/tnt/httpGateway");
    const { createCircuitBreaker } = await import("@/server/tnt/circuitBreaker");
    gateway = new HttpTntGateway({
      baseUrl: "http://tnt.test",
      secret: SECRET,
      fetch: fakeTntFetch as typeof fetch,
      timeoutMs: 500,
      retryDelayMs: 1,
      breaker: createCircuitBreaker({ threshold: 2, cooldownMs: 60_000 }),
      log: (m) => consoleLines.push(m),
    });
    gatewayModule.setTntGatewayForTests(gateway);
  });

  afterEach(() => vi.restoreAllMocks());

  it("serves only the signed-in member's own photo, private and never cached; the request cannot pick another member", async () => {
    const ana = await createTestUser("ana@example.com");
    await createTestUser("beto@example.com").then((beto) => link(beto, "m-beto"));
    await link(ana, "m-ana");
    await signInAs(ana);

    const { res, bytes } = await get("?memberId=m-beto&userId=someone");
    expect(res.status).toBe(200);
    expect(bytes).toEqual(tnt.members.get("m-ana")!.photo);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      "content-type": "image/png",
      "cache-control": "private, no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
      etag: '"pv-3"',
    });
    expect(tnt.calls).toEqual(["GET members/m-ana/photo"]);
  });

  it("passes If-None-Match through: an unchanged photo is a 304 without bytes", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    await signInAs(ana);
    const { res, bytes } = await get("", { "if-none-match": '"pv-3"' });
    expect(res.status).toBe(304);
    expect(bytes.byteLength).toBe(0);
    expect(res.headers.get("etag")).toBe('"pv-3"');
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  });

  it("404 when there is nothing to show: no photo, unlinked, revoked, unknown member, TNT off; 401 without a session", async () => {
    expect((await get()).res.status).toBe(401);

    const carla = await createTestUser("carla@example.com");
    await signInAs(carla);
    const notFound = async () => {
      const { res } = await get();
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    };
    await notFound(); // unlinked
    await link(carla, "m-carla", new Date());
    await notFound(); // revoked link
    expect(tnt.calls).toHaveLength(0);

    await link(carla, "m-carla");
    await notFound(); // no photo in TNT
    expect(tnt.calls).toEqual(["GET members/m-carla/photo"]);

    tnt.members.delete("m-carla");
    await notFound(); // unknown member

    gatewayModule.setTntGatewayForTests(new (await import("@/server/tnt/port")).DisabledTntGateway());
    await notFound(); // TNT off
  });

  it("an older TNT without the route is a 404 and never opens the circuit breaker", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    await signInAs(ana);
    tnt.withoutRoute = true;
    for (let i = 0; i < 4; i += 1) expect((await get()).res.status).toBe(404);
    expect(gateway.breaker.state()).toBe("closed");
    expect(tnt.calls).toHaveLength(4);
  });

  it("TNT down → 503, never cached", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    await signInAs(ana);
    tnt.down = true;
    const { res } = await get();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  });

  it("Perfil status: TNT's status for the own link only; hidden when unlinked, TNT off or an older TNT", async () => {
    const ana = await createTestUser("ana@example.com");
    const beto = await createTestUser("beto@example.com");
    expect(await photoService.getMemberPhotoCard(ana)).toBeNull(); // unlinked
    await link(ana, "m-ana");
    await link(beto, "m-beto");
    expect(await photoService.getMemberPhotoCard(ana)).toEqual(tnt.members.get("m-ana")!.status);
    expect(await photoService.getMemberPhotoCard(beto)).toEqual(tnt.members.get("m-beto")!.status);
    // A cached "current" whose expiry has passed (stale snapshot) reads expired, never valid.
    expect(await photoService.getMemberPhotoCard(ana, { now: new Date("2027-07-01T12:00:00.000Z") })).toEqual({
      ...tnt.members.get("m-ana")!.status,
      status: "expired",
    });
    // The dev preview only applies with the development fake TNT.
    expect(await photoService.getMemberPhotoCard(ana, { devScenario: "missing" })).toEqual(tnt.members.get("m-ana")!.status);

    await truncateTables("tnt_membership_cache");
    tnt.withoutRoute = true;
    expect(await photoService.getMemberPhotoCard(ana)).toBeNull();

    gatewayModule.setTntGatewayForTests(new (await import("@/server/tnt/port")).DisabledTntGateway());
    expect(await photoService.getMemberPhotoCard(beto)).toBeNull();
  });

  it("the photo is never stored in the database nor written to the logs", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    await signInAs(ana);
    await get();
    await photoService.getMemberPhotoCard(ana);
    tnt.members.get("m-ana")!.photo = new TextEncoder().encode("SECRET_PHOTO_NOT_AN_IMAGE");
    expect((await get()).res.status).toBe(404);

    const tables = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    let dump = "";
    for (const { table_name } of tables) {
      const rows = await db.execute(sql.raw(`select row_to_json(t)::text as j from "${table_name}" t`));
      dump += rows.map((r) => String((r as { j: string }).j)).join("\n");
    }
    expect(dump).not.toMatch(/SECRET_PHOTO|pv-3/);
    expect(consoleLines.join("\n")).not.toMatch(/SECRET_PHOTO|m-ana|pv-3/);
  });
});
