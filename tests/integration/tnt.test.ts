/**
 * TNT integration against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped). TNT itself is NEVER called: the real HttpTntGateway talks to an
 * in-memory fake of the contract through a mocked fetch.
 *
 * Covers: invite gate (+ cache, fail closed), linking flows A and C (the document
 * number is never persisted or logged), unlink, membership cache / stale behaviour,
 * the access QR passthrough (never in coach context or notifications), the trainer
 * role (grant / re-verify / revoke / manual), trainer scope + audit rows, templates
 * CRUD and sharing, assign → propose → accept / reject, pending routines delivered on
 * link, and user isolation of every new server action.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/server/users/service";
import { createTestUser, truncateTables } from "./helpers";

const session = vi.hoisted(() => ({ user: null as AppUser | null, cookies: new Map<string, string>() }));
vi.mock("@/server/users/currentUser", () => ({
  requireUser: async () => {
    if (!session.user) throw new Error("no session");
    return session.user;
  },
  requireSignedInUser: async () => {
    if (!session.user) throw new Error("no session");
    return { status: "ok", user: session.user };
  },
  getCurrentUser: async () => session.user,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  // As behind Traefik: the client forged the leftmost X-Forwarded-For hop; X-Real-IP is the proxy's.
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.66, 203.0.113.7", "x-real-ip": "203.0.113.7", "user-agent": "vitest-agent" }),
  cookies: async () => ({
    get: (name: string) => (session.cookies.has(name) ? { name, value: session.cookies.get(name)! } : undefined),
    set: (name: string, value: string) => session.cookies.set(name, value),
  }),
}));

const TEST_URL = process.env.TEST_DATABASE_URL;

// ---------------------------------------------------------------------------
// In-memory TNT (contract shapes), reached through fetch
// ---------------------------------------------------------------------------

const DNI = "40404040";
/** Ana's member code. The contract's access QR payload is exactly members.code, so this is also her QR. */
const ANA_CODE = "TNT0001";

/** The contract's members.status values (a freeze never changes it). */
type MemberStatus = "active" | "prospect" | "inactive" | "paused" | "suspended";

interface FakeMember {
  id: string;
  code: string;
  email: string | null;
  firstName: string;
  status: MemberStatus;
  /** The membership itself (default "active"); frozen = an active freeze covers today. */
  membership?: "active" | "frozen" | "expired";
  gym: { id: string; name: string };
  doc: string;
  /** TNT's trainer assignment (members.assigned_trainer_id). */
  assignedTrainerId?: string;
  /** Sedes the current membership may enter (default: the home sede, single_gym). */
  accessGymIds?: string[];
}

/** TNT's verdict, in the contract's order: suspended, then current (frozen counts), member_inactive, expired. */
function blockReasonOf(m: FakeMember): string {
  if (m.status === "suspended") return "suspended";
  if (m.membership === "expired") return "expired";
  return m.status === "active" ? "none" : "member_inactive";
}
const isCurrentOf = (m: FakeMember) => blockReasonOf(m) === "none";
/** membership.current.status: frozen / expired, else active (also for an inactive member's current plan). */
const currentStatusOf = (m: FakeMember) => m.membership ?? "active";
/** Contract member-code input: exact, then an all-digit input in its 3-digit canonical form (`7` → `007`). */
function findByCode(code: unknown): FakeMember | undefined {
  const input = String(code ?? "");
  const exact = tnt.members.find((x) => x.code === input);
  if (exact || !/^\d+$/.test(input)) return exact;
  const canonical = String(Number(input)).padStart(3, "0");
  return tnt.members.find((x) => x.code === canonical);
}
/** TNT's base path (docs/integrations/jamgym.md): the router is mounted under /api. */
const CONTRACT_PREFIX = "/api/integrations/jamgym/v1/";
const GYM_NAMES: Record<string, string> = { g1: "Sede Uno", g2: "Sede Dos" };

const tnt = {
  down: false,
  /** TNT_API_URL points at a tnt-api without the integration routes: every call is a bare 404. */
  routesMissing: false,
  calls: [] as string[],
  bodies: [] as string[],
  members: [] as FakeMember[],
  staff: new Map<string, { id: string; role: string; active: boolean; gymIds: string[]; displayName: string }>(),
  challenges: new Map<string, string>(),
  reset() {
    this.down = false;
    this.routesMissing = false;
    this.calls = [];
    this.bodies = [];
    this.challenges.clear();
    this.members = [
      { id: "m-ana", code: ANA_CODE, email: "ana@example.com", firstName: "Ana", status: "active", gym: { id: "g1", name: "Sede Uno" }, doc: DNI },
      // Inactive member (plan still current → member_inactive): only his assigned trainer (s-1) sees him.
      { id: "m-beto", code: "TNT0002", email: "beto@example.com", firstName: "Beto", status: "inactive", gym: { id: "g1", name: "Sede Uno" }, doc: "50505050", assignedTrainerId: "s-1" },
      { id: "m-carla", code: "TNT0003", email: null, firstName: "Carla", status: "active", gym: { id: "g1", name: "Sede Uno" }, doc: "60606060" },
      { id: "m-dani", code: "TNT0004", email: "dani.tnt@example.com", firstName: "Dani", status: "active", gym: { id: "g2", name: "Sede Dos" }, doc: "70707070" },
      // A code issued by TNT's sequence (3 digits): typed as "7" it still resolves.
      { id: "m-eva", code: "007", email: "eva.tnt@example.com", firstName: "Eva", status: "active", gym: { id: "g2", name: "Sede Dos" }, doc: "80808080" },
    ];
    this.staff = new Map([
      ["trainer1@example.com", { id: "s-1", role: "trainer", active: true, gymIds: ["g1"], displayName: "Tomás Entrenador" }],
      ["trainer2@example.com", { id: "s-2", role: "trainer", active: true, gymIds: ["g1"], displayName: "Tere Entrenadora" }],
      ["trainer3@example.com", { id: "s-3", role: "trainer", active: true, gymIds: ["g2"], displayName: "Toño Otra Sede" }],
      ["desk@example.com", { id: "s-9", role: "receptionist", active: true, gymIds: ["g1"], displayName: "Recepción" }],
    ]);
  },
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
/** The contract's "no such member / staff" answer. */
const notFound = () => json(404, { error: "not_found" });

const summaryOf = (m: FakeMember) => ({
  member: { id: m.id, code: m.code, displayName: `${m.firstName} T.`, status: m.status },
  homeGym: { ...m.gym, address: "Calle Demo 1", district: "Centro" },
  membership: {
    isCurrent: isCurrentOf(m),
    blockReason: blockReasonOf(m),
    current: { planName: "Plan Demo", status: currentStatusOf(m), startDate: "2026-01-01", endDate: "2027-01-01", accessScope: "single_gym", gymNames: [m.gym.name] },
    scheduled: null,
  },
  freeze: { active: m.membership === "frozen", startsOn: null, resumeOn: m.membership === "frozen" ? "2027-01-20" : null, daysLeftThisMembership: 10 },
  // Exactly members.code, verbatim (contract).
  access: { qrPayload: m.code, qrFormat: "text" },
});

async function fakeTntFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  // Like TNT's real server: only paths under /api/integrations/jamgym/v1 exist; anything else is Hono's plain 404.
  if (!url.pathname.startsWith(CONTRACT_PREFIX)) return new Response("404 Not Found", { status: 404 });
  const path = url.pathname.slice(CONTRACT_PREFIX.length);
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  tnt.calls.push(`${init?.method ?? "GET"} ${path}`);
  if (init?.body) tnt.bodies.push(String(init.body));
  if ((init?.headers as Record<string, string>)["x-tnt-jamgym-secret"] !== "test-integration-secret") return json(401, {});
  if (tnt.down) return json(503, {});
  if (tnt.routesMissing) return new Response("Cannot POST", { status: 404 });
  if (path === "members/resolve-email") {
    const m = tnt.members.find((x) => x.email === body.email);
    return m
      ? json(200, { member: { id: m.id, code: m.code, firstName: m.firstName, lastInitial: "T", status: m.status, homeGym: m.gym } })
      : notFound();
  }
  const summary = /^members\/([^/]+)\/summary$/.exec(path);
  if (summary) {
    const m = tnt.members.find((x) => x.id === decodeURIComponent(summary[1]!));
    return m ? json(200, summaryOf(m)) : notFound();
  }
  if (path === "link/challenge") {
    const found = findByCode(body.code);
    const m = found && found.doc === body.documentNumber && body.documentType === "dni" ? found : undefined;
    if (!m) return notFound();
    if (!m.email) return json(422, { error: "no_contact" });
    const id = `chl-${tnt.challenges.size + 1}`;
    tnt.challenges.set(id, m.id);
    return json(200, { challengeId: id, channel: "email", maskedDestination: "a***@example.com", expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() });
  }
  if (path === "link/verify") {
    const memberId = tnt.challenges.get(body.challengeId);
    if (!memberId || body.otp !== "123456") return json(400, { error: "invalid_or_expired" });
    return json(200, { memberId });
  }
  if (path === "staff/resolve-email") {
    const s = tnt.staff.get(body.email);
    return s ? json(200, { staff: { ...s, external: false } }) : notFound();
  }
  if (path === "trainer/member-lookup") {
    const staff = [...tnt.staff.values()].find((s) => s.id === body.staffId && s.active && s.role === "trainer");
    if (!staff) return json(403, { error: "forbidden" });
    const m = findByCode(body.code);
    // Plan access (not the home sede) of a CURRENT member (member active too), or the assigned trainer; out of scope = unknown code.
    const access = isCurrentOf(m ?? ({} as FakeMember)) ? (m!.accessGymIds ?? [m!.gym.id]) : [];
    if (!m || (m.assignedTrainerId !== staff.id && !access.some((g) => staff.gymIds.includes(g)))) return notFound();
    const accessGymNames = access.map((g) => GYM_NAMES[g] ?? g).sort();
    return json(200, { member: { id: m.id, code: m.code, displayName: `${m.firstName} T.`, homeGymName: m.gym.name, membershipActive: isCurrentOf(m) && m.membership !== "frozen", accessGymNames } });
  }
  return json(404, {});
}

describe.skipIf(!TEST_URL)("TNT integration (real database, mocked TNT)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let gatewayModule: typeof import("@/server/tnt/gateway");
  let users: typeof import("@/server/users/service");
  let identity: typeof import("@/server/tnt/identity");
  let links: typeof import("@/server/tnt/links");
  let membership: typeof import("@/server/tnt/membership");
  let signIn: typeof import("@/server/tnt/signIn");
  let profiles: typeof import("@/server/trainer/profiles");
  let scope: typeof import("@/server/trainer/scope");
  let members: typeof import("@/server/trainer/members");
  let templates: typeof import("@/server/trainer/templates");
  let assignments: typeof import("@/server/trainer/assignments");
  let routines: typeof import("@/server/routines/service");
  let notifications: typeof import("@/server/social/notifications");
  let athlete: typeof import("@/server/athlete/service");
  let linkActions: typeof import("@/app/vincular/actions");
  let rutinaActions: typeof import("@/app/rutina/actions");
  let trainerActions: typeof import("@/app/entrenador/actions");
  let perfilActions: typeof import("@/app/perfil/actions");
  let httpGateway: typeof import("@/server/tnt/httpGateway");
  let breaker: typeof import("@/server/tnt/circuitBreaker");

  const consoleLines: string[] = [];
  const asUser = async (id: string) => users.toAppUser((await users.getUserById(id))!);
  const signInAs = async (id: string) => {
    session.user = await asUser(id);
    return session.user;
  };

  function useHttpGateway() {
    gatewayModule.setTntGatewayForTests(
      new httpGateway.HttpTntGateway({
        baseUrl: "http://tnt.test",
        secret: "test-integration-secret",
        fetch: fakeTntFetch as typeof fetch,
        timeoutMs: 500,
        retryDelayMs: 1,
        // Never open during the suite: each test decides when TNT is down.
        breaker: breaker.createCircuitBreaker({ threshold: 10_000 }),
        log: (m) => consoleLines.push(m),
      }),
    );
  }

  let exerciseIds: string[] = [];
  const day = (dayOfWeek: number, ids = exerciseIds.slice(0, 2)) => ({
    dayOfWeek,
    title: `Día ${dayOfWeek}`,
    exercises: ids.map((exerciseId) => ({ exerciseId, sets: 3, repMin: 8, repMax: 12 })),
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    await (await import("@/db/seed")).seed();
    schema = await import("@/db/schema");
    gatewayModule = await import("@/server/tnt/gateway");
    users = await import("@/server/users/service");
    identity = await import("@/server/tnt/identity");
    links = await import("@/server/tnt/links");
    membership = await import("@/server/tnt/membership");
    signIn = await import("@/server/tnt/signIn");
    profiles = await import("@/server/trainer/profiles");
    scope = await import("@/server/trainer/scope");
    members = await import("@/server/trainer/members");
    templates = await import("@/server/trainer/templates");
    assignments = await import("@/server/trainer/assignments");
    routines = await import("@/server/routines/service");
    notifications = await import("@/server/social/notifications");
    athlete = await import("@/server/athlete/service");
    linkActions = await import("@/app/vincular/actions");
    rutinaActions = await import("@/app/rutina/actions");
    trainerActions = await import("@/app/entrenador/actions");
    perfilActions = await import("@/app/perfil/actions");
    httpGateway = await import("@/server/tnt/httpGateway");
    breaker = await import("@/server/tnt/circuitBreaker");
    const rows = await db.execute<{ id: string }>(sql`select id from exercises where owner_user_id is null and archived = false order by name limit 4`);
    exerciseIds = rows.map((r) => r.id);
  });

  afterAll(async () => {
    gatewayModule?.setTntGatewayForTests(null);
    await closeDb?.();
  });

  beforeEach(async () => {
    tnt.reset();
    session.user = null;
    session.cookies.clear();
    consoleLines.length = 0;
    links.resetLinkRateLimits();
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        consoleLines.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === "string" ? a : JSON.stringify(a))).join(" "));
      });
    }
    // The audit log is append-only (no DELETE; TRUNCATE only through the test helper). Users are deleted row by row so the
    // shared exercise library (owner NULL) survives; their own data cascades.
    await truncateTables("trainer_audit_log, tnt_identity_checks, pending_trainer_routines, invites");
    await db.execute(sql.raw("delete from users"));
    useHttpGateway();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  /** Every text value stored in the database, for "was X ever persisted?" checks. */
  async function databaseDump(): Promise<string> {
    const tables = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    let dump = "";
    for (const { table_name } of tables) {
      const rows = await db.execute(sql.raw(`select row_to_json(t)::text as j from "${table_name}" t`));
      dump += rows.map((r) => String((r as { j: string }).j)).join("\n");
    }
    return dump;
  }

  // -------------------------------------------------------------------------

  it("integration disabled: every TNT feature says so and the gate denies", async () => {
    gatewayModule.setTntGatewayForTests(null);
    const a = await createTestUser("ana@example.com");
    expect(gatewayModule.getTntGateway().kind).toBe("disabled");
    expect(await membership.getMembership(a)).toEqual({ state: "disabled" });
    expect(await membership.getAccessPass(a)).toEqual({ state: "disabled" });
    expect(await identity.tntGateForEmail("ana@example.com")).toBe("denied");
    expect(await users.signInDecision("ana@example.com")).toBe("denied");
    await signInAs(a);
    expect(await linkActions.startOtpChallengeAction({ code: "TNT0001", documentType: "dni", documentNumber: DNI })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/no está activa/),
    });
  });

  it("invite gate: active members and staff count as invited; cached; fails closed when TNT is down", async () => {
    expect(await users.signInDecision("ana@example.com")).toBe("allowed");
    expect(await users.signInDecision("desk@example.com")).toBe("allowed");
    expect(await users.signInDecision("beto@example.com")).toBe("denied");
    expect(await users.signInDecision("stranger@example.com")).toBe("denied");

    // Cached: a second check within 10 minutes does not ask TNT.
    const before = tnt.calls.length;
    expect(await identity.tntGateForEmail("ana@example.com")).toBe("allowed");
    expect(tnt.calls.length).toBe(before);

    tnt.down = true;
    // Unknown email while TNT is down: fail closed.
    expect(await users.signInDecision("newcomer@example.com")).toBe("unavailable");
    // A recent positive answer (stale but within the grace week) still counts.
    const later = new Date(Date.now() + 2 * 3_600_000);
    expect(await identity.tntGateForEmail("ana@example.com", db, later)).toBe("allowed");
    expect(await identity.tntGateForEmail("ana@example.com", db, new Date(Date.now() + 8 * 24 * 3_600_000))).toBe("unavailable");

    // Invited and linked people never depend on TNT.
    await db.insert(schema.invites).values({ email: "invited@example.com" });
    expect(await users.signInDecision("invited@example.com")).toBe("allowed");
    const linked = await createTestUser("linked@example.com");
    await db.insert(schema.tntMemberLinks).values({ userId: linked, tntMemberId: "m-x", memberCode: "X1", method: "otp" });
    expect(await users.signInDecision("linked@example.com")).toBe("allowed");
    expect(await users.hasAccess((await users.getUserById(linked))!)).toBe(true);
    const unknown = await createTestUser("nobody@example.com");
    expect(await users.hasAccess((await users.getUserById(unknown))!)).toBe(false);
  });

  it("flow A: '¿Eres tú?' from the verified email, then confirm links (method email)", async () => {
    const a = await createTestUser("ana@example.com");
    await signIn.syncTntOnSignIn(a, "ana@example.com");
    const { shouldPromptLink } = await import("@/server/tnt/linkPrompt");
    expect(await shouldPromptLink({ id: a, email: "ana@example.com" }, false)).toBe(true);
    expect(await shouldPromptLink({ id: a, email: "ana@example.com" }, true)).toBe(false);
    expect(await links.getLinkSuggestion({ id: a, email: "ana@example.com" })).toEqual({ firstName: "Ana", lastInitial: "T", homeGymName: "Sede Uno" });

    await signInAs(a);
    // Current membership: the client may promise the QR and open /membresia.
    expect(await linkActions.confirmEmailLinkAction()).toEqual({ ok: true, data: { membershipAllowed: true } });
    const link = await links.getActiveLink(a);
    expect(link).toMatchObject({ tntMemberId: "m-ana", memberCode: "TNT0001", method: "email" });
    expect(await shouldPromptLink({ id: a, email: "ana@example.com" }, false)).toBe(false);
    // The membership was prefetched right after linking.
    expect(await membership.getMembership(a)).toMatchObject({ state: "ok", stale: false });

    // The same member cannot be linked to a second account.
    const other = await createTestUser("other@example.com");
    tnt.members[0]!.email = "other@example.com";
    await signInAs(other);
    expect(await linkActions.confirmEmailLinkAction()).toMatchObject({ ok: false, error: expect.stringMatching(/otra cuenta/) });

    // "No soy yo" stops the prompt on this device.
    const b = await createTestUser("dani.tnt@example.com");
    await signInAs(b);
    await linkActions.dismissLinkPromptAction();
    expect(session.cookies.get("jamgym_tnt_link_prompt")).toBe("dismissed");
  });

  it("flow C: a short numeric code is sent as typed; TNT resolves `7` to `007` and the link keeps TNT's code", async () => {
    const a = await createTestUser("eva.app@example.com");
    await signInAs(a);
    expect(await linkActions.startOtpChallengeAction({ code: "7", documentType: "dni", documentNumber: "80808080" })).toEqual({
      ok: true,
      data: { maskedDestination: "a***@example.com" },
    });
    expect(tnt.bodies.some((b) => JSON.parse(b).code === "7")).toBe(true);
    // TNT's expiresAt (10 min) bounds the challenge.
    const [challenge] = await db.select().from(schema.tntLinkChallenges);
    expect(challenge!.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 10 * 60_000 + 1000);
    expect(await linkActions.verifyOtpChallengeAction("123456")).toEqual({ ok: true, data: { membershipAllowed: true } });
    // The prefetched summary carries TNT's canonical code: the link and the QR use it.
    expect(await links.getActiveLink(a)).toMatchObject({ tntMemberId: "m-eva", memberCode: "007" });
    expect(await membership.getAccessPass(a)).toMatchObject({ state: "ok", qrPayload: "007", memberCode: "007" });
  });

  it("flow C: code + DNI → emailed code → link; the DNI is never persisted or logged", async () => {
    const a = await createTestUser("someone.else@example.com");
    await signInAs(a);
    const started = await linkActions.startOtpChallengeAction({ code: " tnt0001 ", documentType: "dni", documentNumber: "40.404.040" });
    expect(started).toEqual({ ok: true, data: { maskedDestination: "a***@example.com" } });
    // The DNI went to TNT in the request body only.
    expect(tnt.bodies.some((b) => b.includes(DNI))).toBe(true);

    expect(await linkActions.verifyOtpChallengeAction("000000")).toMatchObject({ ok: false, error: expect.stringMatching(/no es correcto/) });
    const [challenge] = await db.select().from(schema.tntLinkChallenges);
    expect(challenge).toMatchObject({ userId: a, attempts: 1, memberCode: "TNT0001" });

    expect(await linkActions.verifyOtpChallengeAction("123456")).toEqual({ ok: true, data: { membershipAllowed: true } });
    expect(await links.getActiveLink(a)).toMatchObject({ tntMemberId: "m-ana", method: "otp", memberCode: "TNT0001" });
    expect(await db.select().from(schema.tntLinkChallenges)).toHaveLength(0);

    // Never stored anywhere, never logged.
    expect(await databaseDump()).not.toContain(DNI);
    expect(consoleLines.join("\n")).not.toContain(DNI);
  });

  it("flow C errors: no contact (go to reception), wrong data, TNT down, rate limit, validation", async () => {
    const a = await createTestUser("x1@example.com");
    await signInAs(a);
    expect(await linkActions.startOtpChallengeAction({ code: "TNT0003", documentType: "dni", documentNumber: "60606060" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/recepción/),
    });
    expect(await linkActions.startOtpChallengeAction({ code: "TNT0001", documentType: "dni", documentNumber: "11111111" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/No encontramos un socio con esos datos/),
    });
    expect(await linkActions.startOtpChallengeAction({ code: "TNT0001", documentType: "dni", documentNumber: "123" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/8 dígitos/),
    });
    tnt.down = true;
    expect(await linkActions.startOtpChallengeAction({ code: "TNT0001", documentType: "dni", documentNumber: DNI })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/TNT no responde/),
    });
    tnt.down = false;
    await linkActions.startOtpChallengeAction({ code: "TNT0001", documentType: "dni", documentNumber: DNI });
    await linkActions.startOtpChallengeAction({ code: "TNT0001", documentType: "dni", documentNumber: DNI });
    expect(await linkActions.startOtpChallengeAction({ code: "TNT0001", documentType: "dni", documentNumber: DNI })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Demasiados intentos/),
    });
    // Without an own challenge, verifying does nothing (challenges are per user).
    const b = await createTestUser("x2@example.com");
    await signInAs(b);
    expect(await linkActions.verifyOtpChallengeAction("123456")).toMatchObject({ ok: false, error: expect.stringMatching(/caducó/) });
    expect(await links.getActiveLink(b)).toBeNull();
    expect(await databaseDump()).not.toContain(DNI);
    expect(consoleLines.join("\n")).not.toContain(DNI);
  });

  it("unlink revokes the link, clears the cache, keeps history and allows linking again", async () => {
    const a = await createTestUser("ana@example.com");
    await signInAs(a);
    await linkActions.confirmEmailLinkAction();
    expect(await db.select().from(schema.tntMembershipCache)).toHaveLength(1);
    expect(await linkActions.unlinkTntAction()).toEqual({ ok: true, data: undefined });
    expect(await links.getActiveLink(a)).toBeNull();
    expect(await db.select().from(schema.tntMembershipCache)).toHaveLength(0);
    expect(await membership.getAccessPass(a)).toEqual({ state: "unlinked" });
    expect(await db.select().from(schema.tntMemberLinks)).toHaveLength(1);
    expect(await linkActions.confirmEmailLinkAction()).toEqual({ ok: true, data: { membershipAllowed: true } });
    expect(await db.select().from(schema.tntMemberLinks)).toHaveLength(2);
  });

  it("membership: cached for 12 min, stale-while-revalidate, cached data with a label when TNT is down", async () => {
    const a = await createTestUser("ana@example.com");
    await db.insert(schema.tntMemberLinks).values({ userId: a, tntMemberId: "m-ana", memberCode: "TNT0001", method: "email" });
    const t0 = new Date();
    const first = await membership.getMembership(a, { now: t0 });
    expect(first).toMatchObject({ state: "ok", stale: false, tntUnavailable: false, snapshot: { member: { code: ANA_CODE, status: "active" } } });
    const calls = tnt.calls.length;

    // Fresh: no TNT call.
    await membership.getMembership(a, { now: new Date(t0.getTime() + 5 * 60_000) });
    expect(tnt.calls.length).toBe(calls);

    // Stale: served at once, refreshed in the background.
    // A freeze starts: the member stays active, the current plan reads frozen and still counts as current.
    tnt.members[0]!.membership = "frozen";
    const frozen = { member: { status: "active" }, membership: { isCurrent: true, blockReason: "none", current: { status: "frozen" } }, freeze: { active: true } };
    const tasks: (() => Promise<void>)[] = [];
    const stale = await membership.getMembership(a, { now: new Date(t0.getTime() + 13 * 60_000), schedule: (task) => tasks.push(task) });
    expect(stale).toMatchObject({ state: "ok", stale: true, snapshot: { membership: { current: { status: "active" } }, freeze: { active: false } } });
    expect(tasks).toHaveLength(1);
    await tasks[0]!();
    const refreshed = await membership.getMembership(a);
    expect(refreshed).toMatchObject({ state: "ok", stale: false, snapshot: frozen });

    // TNT down: cached data, clearly flagged; the app never re-decides the status.
    tnt.down = true;
    const down = await membership.getMembership(a, { now: new Date(Date.now() + 20 * 60_000) });
    expect(down).toMatchObject({ state: "ok", tntUnavailable: true, snapshot: frozen });
    tnt.down = false;

    // An inactive member: TNT keeps the plan "active" and blocks with member_inactive (the app never mixes the two).
    tnt.members[0]!.membership = undefined;
    tnt.members[0]!.status = "inactive";
    expect(await membership.refreshMembership(a)).toMatchObject({
      snapshot: { member: { status: "inactive" }, membership: { isCurrent: false, blockReason: "member_inactive", current: { status: "active" } } },
    });
    tnt.members[0]!.status = "active";
    tnt.down = true;

    // No cache and TNT down → unavailable; TNT forgets the member → not_found and cache cleared.
    const b = await createTestUser("dani.tnt@example.com");
    await db.insert(schema.tntMemberLinks).values({ userId: b, tntMemberId: "m-dani", memberCode: "TNT0004", method: "email" });
    expect(await membership.getMembership(b)).toEqual({ state: "unavailable" });
    tnt.down = false;
    tnt.members = tnt.members.filter((m) => m.id !== "m-ana");
    expect(await membership.refreshMembership(a)).toEqual({ state: "not_found" });
    expect(await db.select().from(schema.tntMembershipCache).where(sql`user_id = ${a}`)).toHaveLength(0);
    expect(await membership.getAccessPass(a)).toEqual({ state: "not_found" });
  });

  it("access QR: TNT's payload (members.code) passes through untouched and never reaches the server cache, coach, notifications or logs", async () => {
    const a = await createTestUser("ana@example.com");
    await signInAs(a);
    await linkActions.confirmEmailLinkAction();
    const pass = await membership.getAccessPass(a);
    expect(pass).toMatchObject({ state: "ok", qrPayload: ANA_CODE, memberCode: ANA_CODE, memberName: "Ana T.", status: { label: "Activa" } });

    // The payload equals the member code (stored with the link), so the check is structural: no access block is cached.
    const [cache] = await db.select().from(schema.tntMembershipCache);
    expect(cache!.summary).not.toHaveProperty("access");
    expect(await databaseDump()).not.toContain("qrPayload");

    // Coach context.
    const summary = JSON.stringify(await athlete.getAthleteSummary(a));
    expect(summary).not.toContain(ANA_CODE);
    // Notifications (a trainer routine for this member).
    const t = await createTestUser("trainer1@example.com");
    await signIn.syncTntOnSignIn(t, "trainer1@example.com");
    const ctx = (await profiles.getTrainerContext(await asUser(t)))!;
    await scope.lookupMemberByCode(ctx, "TNT0001", scope.NO_META);
    await assignments.sendRoutineToMember(ctx, { tntMemberId: "m-ana", name: "Rutina de fuerza", days: [day(1)] }, scope.NO_META);
    const list = JSON.stringify(await notifications.listNotifications(a));
    expect(list).not.toContain(ANA_CODE);
    expect(consoleLines.join("\n")).not.toContain(ANA_CODE);

    // TNT down: the page falls back to the device copy, with the last known status.
    tnt.down = true;
    expect(await membership.getAccessPass(a)).toEqual({ state: "unavailable", lastKnownStatus: { label: "Activa", tone: "success" } });
  });

  it("trainer role: granted at sign-in for active TNT trainers, re-verified after 24 h, revoked when inactive; manual grants by admins", async () => {
    const t = await createTestUser("trainer1@example.com");
    const desk = await createTestUser("desk@example.com");
    await signIn.syncTntOnSignIn(t, "trainer1@example.com");
    await signIn.syncTntOnSignIn(desk, "desk@example.com");
    expect(await profiles.getTrainerProfileRow(desk)).toBeNull();
    const row = await profiles.getTrainerProfileRow(t);
    expect(row).toMatchObject({ source: "tnt", tntStaffId: "s-1", gymIds: ["g1"], displayName: "Tomás Entrenador", revokedAt: null });
    const user = await asUser(t);
    expect(await profiles.getTrainerContext(user)).toMatchObject({ userId: t, gymIds: ["g1"] });

    // 25 h later and TNT down: still within the 72 h grace, nothing revoked.
    tnt.down = true;
    expect(await profiles.getTrainerContext(user, new Date(Date.now() + 25 * 3_600_000))).not.toBeNull();
    expect(await profiles.getTrainerContext(user, new Date(Date.now() + 80 * 3_600_000))).toBeNull();
    expect((await profiles.getTrainerProfileRow(t))!.revokedAt).toBeNull();

    // 25 h later, TNT says inactive → revoked.
    tnt.down = false;
    tnt.staff.get("trainer1@example.com")!.active = false;
    expect(await profiles.getTrainerContext(user, new Date(Date.now() + 25 * 3_600_000))).toBeNull();
    expect((await profiles.getTrainerProfileRow(t))!.revokedAt).not.toBeNull();
    // Back to active → granted again at the next sign-in.
    tnt.staff.get("trainer1@example.com")!.active = true;
    await signIn.syncTntOnSignIn(t, "trainer1@example.com");
    expect(await profiles.getTrainerContext(user)).not.toBeNull();

    // Manual grants (admins only), untouched by the TNT sync.
    vi.stubEnv("ADMIN_EMAILS", "boss@example.com");
    const boss = await createTestUser("boss@example.com");
    const tester = await createTestUser("tester@example.com");
    await signInAs(tester);
    expect(await perfilActions.grantTrainerAction({ email: "tester@example.com", tntStaffId: "", gymIds: "" })).toMatchObject({ ok: false });
    await signInAs(boss);
    expect(await perfilActions.grantTrainerAction({ email: "tester@example.com", tntStaffId: "s-2", gymIds: "g1" })).toEqual({ ok: true, data: undefined });
    await signIn.syncTntOnSignIn(tester, "tester@example.com");
    expect(await profiles.getTrainerContext(await asUser(tester))).toMatchObject({ source: "admin", tntStaffId: "s-2" });
    expect(await perfilActions.revokeTrainerAction(tester)).toEqual({ ok: true, data: undefined });
    expect(await profiles.getTrainerContext(await asUser(tester))).toBeNull();

    // An admin revoking a TNT-granted trainer sticks: the next sign-in does not re-grant it…
    expect(await perfilActions.revokeTrainerAction(t)).toEqual({ ok: true, data: undefined });
    await signIn.syncTntOnSignIn(t, "trainer1@example.com");
    expect(await profiles.getTrainerContext(user)).toBeNull();
    expect(await profiles.getTrainerProfileRow(t)).toMatchObject({ source: "admin", revokedAt: expect.any(Date) });
    // …only an explicit admin grant brings it back.
    expect(await perfilActions.grantTrainerAction({ email: "trainer1@example.com", tntStaffId: "s-1", gymIds: "g1" })).toEqual({ ok: true, data: undefined });
    expect(await profiles.getTrainerContext(user)).not.toBeNull();
  });

  it("a 404 without the contract body (routes not deployed / wrong base URL) never revokes, wipes caches or denies", async () => {
    const a = await createTestUser("ana@example.com");
    await signInAs(a);
    await linkActions.confirmEmailLinkAction();
    const t = await createTestUser("trainer1@example.com");
    await signIn.syncTntOnSignIn(t, "trainer1@example.com");
    expect(await identity.tntGateForEmail("ana@example.com")).toBe("allowed");

    tnt.routesMissing = true;
    // Sign-in sync: the trainer keeps the role (TNT counts as unreachable, not "staff not found").
    await signIn.syncTntOnSignIn(t, "trainer1@example.com");
    expect((await profiles.getTrainerProfileRow(t))!.revokedAt).toBeNull();
    expect(await profiles.reverifyTrainer(t, "trainer1@example.com")).toBe(false);
    // Membership: cache kept, access QR not cleared on the device.
    expect(await membership.refreshMembership(a)).not.toEqual({ state: "not_found" });
    expect(await db.select().from(schema.tntMembershipCache)).toHaveLength(1);
    expect((await membership.getAccessPass(a)).state).toBe("unavailable");
    // Invite gate: the earlier positive answer is not overwritten by a negative one.
    expect(await identity.tntGateForEmail("ana@example.com", db, new Date(Date.now() + 20 * 60_000))).toBe("allowed");
    const [check] = await db.select().from(schema.tntIdentityChecks).where(sql`email = 'ana@example.com'`);
    expect(check!.memberActive).toBe(true);
  });

  /** Two trainers of sede g1, one of g2, and members Ana (g1, linked) and Carla (g1, not linked). */
  async function trainerWorld() {
    const ids = {
      t1: await createTestUser("trainer1@example.com"),
      t2: await createTestUser("trainer2@example.com"),
      t3: await createTestUser("trainer3@example.com"),
      ana: await createTestUser("ana@example.com"),
    };
    for (const [key, email] of [
      ["t1", "trainer1@example.com"],
      ["t2", "trainer2@example.com"],
      ["t3", "trainer3@example.com"],
    ] as const) {
      await signIn.syncTntOnSignIn(ids[key], email);
    }
    await db.insert(schema.tntMemberLinks).values({ userId: ids.ana, tntMemberId: "m-ana", memberCode: "TNT0001", method: "email" });
    await athlete.updateProfile(ids.ana, { name: "Ana Atleta", injuries: "Rodilla izquierda", birthYear: 1990, heightCm: 165 });
    await db.insert(schema.chatMessages).values({ userId: ids.ana, role: "user", content: "Mensaje privado al coach" });
    const ctx = async (id: string) => (await profiles.getTrainerContext(await asUser(id)))!;
    return { ...ids, ctx };
  }

  it("trainer scope: TNT decides at lookup, the app re-checks, and every lookup and view is audited", async () => {
    const w = await trainerWorld();
    const t1 = await w.ctx(w.t1);
    const t3 = await w.ctx(w.t3);

    // Not looked up yet → no access.
    await expect(members.getTrainerMemberView(t1, "m-ana", scope.NO_META)).rejects.toThrow(/Busca al socio/);
    // Plan outside the trainer's sedes → TNT answers like an unknown code and nothing is stored.
    await expect(scope.lookupMemberByCode(t3, "TNT0001", scope.NO_META)).rejects.toThrow(/No encontramos un socio con ese código dentro de tu alcance/);
    expect(await db.select().from(schema.trainerMembers)).toHaveLength(0);
    await expect(scope.lookupMemberByCode(t1, "NOPE99", scope.NO_META)).rejects.toThrow(/No encontramos/);

    await signInAs(w.t1);
    expect(await trainerActions.lookupMemberAction("tnt0001")).toEqual({ ok: true, data: { tntMemberId: "m-ana" } });
    const view = await members.getTrainerMemberView(t1, "m-ana", { ip: "203.0.113.7", userAgent: "vitest-agent" });
    expect(view.member).toMatchObject({ memberCode: "TNT0001", memberUserId: w.ana, accessGymNames: ["Sede Uno"] });
    expect(view.training?.profile).toMatchObject({ name: "Ana Atleta", injuries: "Rodilla izquierda", heightCm: 165 });
    expect(view.training!.profile.age).toBeGreaterThan(30);
    // Never the coach chat or the coach's notes.
    expect(JSON.stringify(view)).not.toMatch(/Mensaje privado al coach|coachNotes/);

    const audit = await db.select().from(schema.trainerAuditLog).orderBy(schema.trainerAuditLog.at);
    expect(audit).toEqual([
      // Through the action: the IP is the proxy's X-Real-IP, not the forged leftmost X-Forwarded-For hop.
      expect.objectContaining({ trainerUserId: w.t1, tntStaffId: "s-1", memberUserId: w.ana, tntMemberId: "m-ana", action: "lookup", ip: "203.0.113.7", userAgent: "vitest-agent" }),
      expect.objectContaining({ trainerUserId: w.t1, tntStaffId: "s-1", memberUserId: w.ana, tntMemberId: "m-ana", action: "view", ip: "203.0.113.7", userAgent: "vitest-agent" }),
    ]);
    expect(JSON.stringify(audit)).not.toContain("198.51.100.66");
    // Append-only.
    const appendOnly = async (query: Promise<unknown>) => {
      const error = await query.then(() => null, (e: unknown) => e as Error & { cause?: Error });
      expect(String(error?.cause?.message ?? error?.message)).toMatch(/append-only/);
    };
    await appendOnly(db.execute(sql`update trainer_audit_log set action = 'x'`));
    await appendOnly(db.execute(sql`delete from trainer_audit_log`));
    await appendOnly(db.execute(sql`truncate trainer_audit_log`));
    expect(await db.select().from(schema.trainerAuditLog)).toHaveLength(2);

    // A trainer of the same sede still needs their own lookup.
    await expect(members.getTrainerMemberView(await w.ctx(w.t2), "m-ana", scope.NO_META)).rejects.toThrow(/Busca al socio/);

    // Plan access, not the home sede: Ana's plan also covers g2, so trainer3 (g2 only) finds her.
    tnt.members[0]!.accessGymIds = ["g1", "g2"];
    expect(await scope.lookupMemberByCode(t3, "TNT0001", scope.NO_META)).toMatchObject({ id: "m-ana", accessGymNames: ["Sede Dos", "Sede Uno"] });
    expect((await members.getTrainerMemberView(t3, "m-ana", scope.NO_META)).member.accessGymNames).toEqual(["Sede Dos", "Sede Uno"]);

    // Every open re-asks TNT. TNT down: a relationship confirmed in the last 24 h still works, an older one does not.
    tnt.down = true;
    expect((await members.getTrainerMemberView(t1, "m-ana", scope.NO_META)).member.memberCode).toBe("TNT0001");
    await expect(members.getTrainerMemberView(t1, "m-ana", scope.NO_META, new Date(Date.now() + 25 * 3_600_000))).rejects.toThrow(/TNT no responde/);
    tnt.down = false;

    // TNT now says out of scope (the plan no longer covers the trainer's sedes): denied at once
    // (no 24 h wait), relationship forgotten, denial audited.
    tnt.members[0]!.accessGymIds = ["g2"];
    await expect(members.getTrainerMemberView(t1, "m-ana", { ip: "203.0.113.7", userAgent: "vitest-agent" })).rejects.toThrow(/ya no está dentro de tu alcance/);
    expect(await db.select().from(schema.trainerMembers).where(sql`trainer_user_id = ${w.t1}`)).toHaveLength(0);
    const denied = await db.select().from(schema.trainerAuditLog).where(sql`action = 'scope_denied'`);
    expect(denied).toEqual([expect.objectContaining({ trainerUserId: w.t1, tntMemberId: "m-ana", memberUserId: w.ana, ip: "203.0.113.7" })]);

    // Non-trainers get nothing from trainer actions.
    await signInAs(w.ana);
    expect(await trainerActions.lookupMemberAction("TNT0001")).toMatchObject({ ok: false, error: expect.stringMatching(/solo para entrenadores/) });
  });

  it("templates: CRUD, sharing with the sede, duplicate, library exercises only", async () => {
    const w = await trainerWorld();
    await signInAs(w.t1);
    const personal = await trainerActions.saveTemplateAction(null, { name: "Fuerza base", level: "beginner", goal: "strength", days: [day(1), day(3)] });
    const shared = await trainerActions.saveTemplateAction(null, { name: "Hipertrofia", level: "intermediate", goal: "hypertrophy", shared: true, days: [day(2)] });
    expect(personal.ok && shared.ok).toBe(true);
    const personalId = personal.ok ? personal.data.id : "";
    const sharedId = shared.ok ? shared.data.id : "";
    expect(await templates.listTemplates(await w.ctx(w.t1))).toHaveLength(2);

    // Same sede sees only the shared one; another sede sees none.
    const t2 = await w.ctx(w.t2);
    expect((await templates.listTemplates(t2)).map((t) => t.name)).toEqual(["Hipertrofia"]);
    expect(await templates.listTemplates(await w.ctx(w.t3))).toEqual([]);
    await expect(templates.getTemplate(t2, personalId)).rejects.toThrow(/no encontrada/);

    // Only the owner edits / deletes.
    await signInAs(w.t2);
    expect(await trainerActions.saveTemplateAction(sharedId, { name: "Mía", level: "beginner", goal: "general", days: [day(1)] })).toMatchObject({ ok: false });
    expect(await trainerActions.deleteTemplateAction(sharedId)).toMatchObject({ ok: false });
    const copy = await trainerActions.duplicateTemplateAction(sharedId);
    expect(copy).toMatchObject({ ok: true });
    const copyDetail = await templates.getTemplate(t2, copy.ok ? copy.data.id : "");
    expect(copyDetail).toMatchObject({ name: "Hipertrofia (copia)", shared: false, canEdit: true });

    await signInAs(w.t1);
    expect(await trainerActions.saveTemplateAction(personalId, { name: "Fuerza base v2", level: "beginner", goal: "strength", days: [day(1)] })).toEqual({
      ok: true,
      data: { id: personalId },
    });
    expect((await templates.getTemplate(await w.ctx(w.t1), personalId)).days).toHaveLength(1);
    expect(await trainerActions.deleteTemplateAction(personalId)).toEqual({ ok: true, data: undefined });

    // Templates never hold weights and only use library exercises.
    const custom = await db
      .insert(schema.exercises)
      .values({ ownerUserId: w.t1, name: "Mi ejercicio", slug: "mi-ejercicio", type: "strength", muscleGroup: "chest" })
      .returning({ id: schema.exercises.id });
    expect(
      await trainerActions.saveTemplateAction(null, { name: "Con propio", level: "beginner", goal: "general", days: [day(1, [custom[0]!.id])] }),
    ).toMatchObject({ ok: false, error: expect.stringMatching(/biblioteca/) });
    const [stored] = await db.select().from(schema.trainerTemplates).limit(1);
    expect(JSON.stringify(stored!.days)).not.toMatch(/weight/i);
  });

  it("assign → proposed + notification → accept (active, new cycle) / reject; trainers see the status; audited", async () => {
    const w = await trainerWorld();
    await routines.createRoutine(w.ana, { name: "Mi rutina", days: [day(5)] });
    const t1 = await w.ctx(w.t1);
    await scope.lookupMemberByCode(t1, "TNT0001", scope.NO_META);
    const template = await templates.createTemplate(t1, { name: "Base", level: "beginner", goal: "general", days: [day(1), day(4)] });

    await signInAs(w.t1);
    const sent = await trainerActions.sendRoutineAction({ tntMemberId: "m-ana", name: "Base ajustada", templateId: template.id, days: [day(1), day(4)] });
    expect(sent).toMatchObject({ ok: true, data: { delivered: true } });
    const routineId = sent.ok && sent.data.delivered ? sent.data.routineId : "";
    const second = await trainerActions.sendRoutineAction({ tntMemberId: "m-ana", name: "Desde cero", days: [day(2)] });
    const secondId = second.ok && second.data.delivered ? second.data.routineId : "";

    // Trainer may tweak while it is still proposed.
    expect(await trainerActions.updateProposalAction(routineId, { tntMemberId: "m-ana", name: "Base ajustada v2", days: [day(1), day(4)] })).toEqual({
      ok: true,
      data: undefined,
    });

    const audit = await db.select({ action: schema.trainerAuditLog.action, routineId: schema.trainerAuditLog.routineId }).from(schema.trainerAuditLog);
    expect(audit).toEqual(
      expect.arrayContaining([
        { action: "assign_template", routineId },
        { action: "create_routine", routineId: secondId },
        { action: "update_routine", routineId },
      ]),
    );

    // Member side: proposals and the notification.
    const proposals = await assignments.listRoutineProposals(w.ana);
    expect(proposals.map((p) => [p.name, p.trainerName])).toEqual([
      ["Desde cero", "Tomás Entrenador"],
      ["Base ajustada v2", "Tomás Entrenador"],
    ]);
    const notes = await notifications.listNotifications(w.ana);
    expect(notes.filter((n) => n.type === "trainer_routine")).toHaveLength(2);
    // The gym display name (as on the proposal cards), never the trainer's Google name.
    expect(notes[0]!.text).toBe("Tu entrenador Tomás Entrenador te preparó una rutina.");
    expect(JSON.stringify(notes)).not.toContain('"trainer1"');
    // Proposed routines are not "saved routines" and are never active.
    expect((await routines.listSavedRoutines(w.ana)).map((r) => r.name)).toEqual([]);
    expect((await routines.getActiveRoutine(w.ana))!.name).toBe("Mi rutina");

    // Another user cannot answer Ana's proposal.
    const intruder = await createTestUser("intruder@example.com");
    await signInAs(intruder);
    expect(await rutinaActions.acceptRoutineProposalAction(routineId)).toMatchObject({ ok: false, error: "Rutina no encontrada." });
    expect(await rutinaActions.rejectRoutineProposalAction(routineId)).toMatchObject({ ok: false });

    // Opening the editor on a proposal is audited as a view of it.
    await routinesEditorAuditCheck(t1, routineId);

    await signInAs(w.ana);
    expect(await notifications.countUnreadNotifications(w.ana)).toBe(2);
    expect(await rutinaActions.acceptRoutineProposalAction(routineId)).toEqual({ ok: true, data: undefined });
    expect(await notifications.countUnreadNotifications(w.ana)).toBe(1);
    expect(await rutinaActions.rejectRoutineProposalAction(secondId)).toEqual({ ok: true, data: undefined });
    const active = (await routines.getActiveRoutine(w.ana))!;
    expect(active).toMatchObject({ id: routineId, name: "Base ajustada v2" });
    // Answering a proposal reads its notification.
    expect(await notifications.countUnreadNotifications(w.ana)).toBe(0);
    expect(await routines.getActiveRoutineTrainer(w.ana)).toEqual({ name: "Tomás Entrenador" });
    const [row] = await db.select().from(schema.routines).where(sql`id = ${routineId}`);
    expect(row).toMatchObject({ status: "accepted", source: "trainer", assignedByUserId: w.t1, active: true });
    expect(row!.cycleStartDate).not.toBeNull();
    // The previous routine is kept as a saved routine; the rejected one is not listed.
    expect((await routines.listSavedRoutines(w.ana)).map((r) => r.name)).toEqual(["Mi rutina"]);

    // Trainers see the statuses and can no longer edit an answered routine.
    const view = await members.getTrainerMemberView(t1, "m-ana", scope.NO_META);
    expect(view.sent.map((s) => [s.name, s.status])).toEqual(
      expect.arrayContaining([
        ["Base ajustada v2", "accepted"],
        ["Desde cero", "rejected"],
      ]),
    );
    await signInAs(w.t1);
    expect(await trainerActions.updateProposalAction(routineId, { tntMemberId: "m-ana", name: "Otra", days: [day(1)] })).toMatchObject({ ok: false });
    // Another trainer of the sede cannot edit t1's proposals or send without their own lookup.
    await signInAs(w.t2);
    expect(await trainerActions.sendRoutineAction({ tntMemberId: "m-ana", name: "Intruso", days: [day(1)] })).toMatchObject({ ok: false });
  });

  it("routines for members who have not linked yet are delivered when they link", async () => {
    const w = await trainerWorld();
    const t1 = await w.ctx(w.t1);
    await scope.lookupMemberByCode(t1, "TNT0002", scope.NO_META);
    await signInAs(w.t1);
    const sent = await trainerActions.sendRoutineAction({ tntMemberId: "m-beto", name: "Para cuando llegues", days: [day(1)] });
    expect(sent).toMatchObject({ ok: true, data: { delivered: false } });
    expect((await members.getTrainerMemberView(t1, "m-beto", scope.NO_META)).sent).toEqual([
      expect.objectContaining({ name: "Para cuando llegues", status: "pending_link" }),
    ]);

    const beto = await createTestUser("beto.app@example.com");
    await signInAs(beto);
    await linkActions.startOtpChallengeAction({ code: "TNT0002", documentType: "dni", documentNumber: "50505050" });
    // Linked, but TNT blocks him (member_inactive): the client must not promise the QR.
    expect(await linkActions.verifyOtpChallengeAction("123456")).toEqual({ ok: true, data: { membershipAllowed: false } });
    const proposals = await assignments.listRoutineProposals(beto);
    expect(proposals).toEqual([expect.objectContaining({ name: "Para cuando llegues", trainerName: "Tomás Entrenador" })]);
    expect((await notifications.listNotifications(beto)).map((n) => n.type)).toEqual(["trainer_routine"]);
    const [pending] = await db.select().from(schema.pendingTrainerRoutines);
    expect(pending!.deliveredAt).not.toBeNull();
    expect(pending!.deliveredRoutineId).toBe(proposals[0]!.id);
  });

  /** Proposal editor (trainer side): scope check + a "view" audit row carrying the routine id. */
  async function routinesEditorAuditCheck(trainer: import("@/server/trainer/profiles").TrainerContext, routineId: string) {
    const opened = await assignments.openMemberRoutineEditor(trainer, "m-ana", routineId, { ip: "203.0.113.9", userAgent: "vitest-agent" });
    expect(opened.proposal).toMatchObject({ id: routineId });
    const rows = await db.select().from(schema.trainerAuditLog).where(sql`routine_id = ${routineId} and action = 'view'`);
    expect(rows).toEqual([expect.objectContaining({ trainerUserId: trainer.userId, tntMemberId: "m-ana", ip: "203.0.113.9" })]);
  }

  it("trainer names: no doubled 'tu entrenador' when the trainer account is gone", async () => {
    const w = await trainerWorld();
    const t1 = await w.ctx(w.t1);
    await scope.lookupMemberByCode(t1, "TNT0001", scope.NO_META);
    const sent = await assignments.sendRoutineToMember(t1, { tntMemberId: "m-ana", name: "Huérfana", days: [day(1)] }, scope.NO_META);
    const routineId = sent.delivered ? sent.routineId : "";
    await db.delete(schema.users).where(sql`id = ${w.t1}`);
    expect((await assignments.listRoutineProposals(w.ana)).map((p) => p.trainerName)).toEqual([null]);
    await assignments.acceptRoutineProposal(w.ana, routineId);
    expect(await routines.getActiveRoutineTrainer(w.ana)).toEqual({ name: null });
  });

  it("flow C: parallel verifies cannot exceed the attempt cap", async () => {
    const { MAX_OTP_ATTEMPTS } = await import("@/domain/tntLink");
    const a = await createTestUser("attacker@example.com");
    await signInAs(a);
    expect(await linkActions.startOtpChallengeAction({ code: "TNT0001", documentType: "dni", documentNumber: DNI })).toMatchObject({ ok: true });
    const results = await Promise.all(Array.from({ length: 12 }, () => linkActions.verifyOtpChallengeAction("000000")));
    expect(results.every((r) => !r.ok)).toBe(true);
    expect(tnt.calls.filter((c) => c === "POST link/verify").length).toBeLessThanOrEqual(MAX_OTP_ATTEMPTS);
    // The challenge is spent: even the right code no longer reaches TNT.
    const before = tnt.calls.length;
    expect(await linkActions.verifyOtpChallengeAction("123456")).toMatchObject({ ok: false });
    expect(tnt.calls.length).toBe(before);
    expect(await links.getActiveLink(a)).toBeNull();
  });

  it("double-submitted links are idempotent; unique violations are recognised through drizzle's wrapper", async () => {
    const a = await createTestUser("ana@example.com");
    await signInAs(a);
    const results = await Promise.all([linkActions.confirmEmailLinkAction(), linkActions.confirmEmailLinkAction()]);
    expect(results).toEqual([
      { ok: true, data: { membershipAllowed: true } },
      { ok: true, data: { membershipAllowed: true } },
    ]);
    expect(await db.select().from(schema.tntMemberLinks)).toHaveLength(1);
    const { isUniqueViolation } = await import("@/server/errors");
    const error = await db
      .insert(schema.tntMemberLinks)
      .values({ userId: a, tntMemberId: "m-ana", memberCode: "TNT0001", method: "email" })
      .then(() => null, (e: unknown) => e);
    expect(error).not.toBeNull();
    expect(isUniqueViolation(error)).toBe(true);
  });

  it("admins see people who got in through TNT without an invitation and can switch their coach off", async () => {
    vi.stubEnv("ADMIN_EMAILS", "boss@example.com");
    const boss = await createTestUser("boss@example.com");
    const member = await users.findOrCreateUserByEmail("ana@example.com");
    const invited = await createTestUser("invited@example.com");
    await db.insert(schema.invites).values({ email: "invited@example.com" });
    const admin = await asUser(boss);
    const listed = await users.listUninvitedUsers(admin);
    expect(listed.map((u) => u.email)).toEqual(["ana@example.com"]);
    expect(listed[0]).toMatchObject({ id: member.id, via: "tnt", coachAccess: "enabled" });
    expect(listed.map((u) => u.id)).not.toContain(invited);
    await users.setCoachAccess(admin, member.id, "disabled");
    expect((await users.listUninvitedUsers(admin))[0]).toMatchObject({ coachAccess: "disabled" });
    await expect(users.listUninvitedUsers(await asUser(member.id))).rejects.toThrow(/administrador/);
  });

  it("user isolation: new actions only ever act on the session user", async () => {
    const a = await createTestUser("ana@example.com");
    const b = await createTestUser("beto.other@example.com");
    await signInAs(a);
    await linkActions.confirmEmailLinkAction();
    // B unlinking affects only B.
    await signInAs(b);
    expect(await linkActions.unlinkTntAction()).toEqual({ ok: true, data: undefined });
    expect(await links.getActiveLink(a)).not.toBeNull();
    // B's membership / access never shows A's data.
    expect(await membership.getAccessPass(b)).toEqual({ state: "unlinked" });
    // Trainer actions need the trainer role.
    expect(await trainerActions.saveTemplateAction(null, { name: "X template", level: "beginner", goal: "general", days: [day(1)] })).toMatchObject({ ok: false });
    expect(await trainerActions.sendRoutineAction({ tntMemberId: "m-ana", name: "Nope", days: [day(1)] })).toMatchObject({ ok: false });
    expect(await trainerActions.duplicateTemplateAction("00000000-0000-0000-0000-000000000000")).toMatchObject({ ok: false });
    // Admin-only trainer management.
    expect(await perfilActions.revokeTrainerAction(a)).toMatchObject({ ok: false });
  });
});
