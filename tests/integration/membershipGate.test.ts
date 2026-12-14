/**
 * Membership access gate, enforced server-side (real Postgres; runs only with
 * TEST_DATABASE_URL). Unlike the other suites, the REAL users/currentUser module runs:
 * only the Auth.js session, Next's redirect and the TNT gateway are replaced. TNT itself
 * is never called (an in-memory gateway answers in the contract's shapes).
 *
 * Covers: TNT's isCurrent decides (current / frozen allowed; expired / pending payment
 * / unknown member blocked), the 24 h grace while TNT is down, bypass roles, link
 * first for unlinked TNT members, enforcement in requireUser (pages and server
 * actions), getCurrentUser and the API routes (/api/chat, /api/health/sync; a blocked member
 * may still remove their own phone subscription in /api/push/subscription), the
 * "Ya pagué" re-check, that blocking never deletes data, and the stale-while-revalidate
 * of a current verdict (Next's `after` is replaced by a queue the tests run by hand).
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TntGateway, TntMemberSummary } from "@/server/tnt/port";
import { createTestUser, truncateTables } from "./helpers";

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/auth", () => ({
  auth: async () => (session.userId ? { user: { id: session.userId } } : null),
  NOT_INVITED_PATH: "/sin-invitacion",
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
/** Next's `after`: queued ("request" scope) or throwing like outside a request scope. */
const afterHook = vi.hoisted(() => ({ scope: "request" as "request" | "none", tasks: [] as Array<() => Promise<void>> }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<void>) => {
    if (afterHook.scope === "none") throw new Error("`after` was called outside a request scope.");
    afterHook.tasks.push(task);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => {} }),
}));

const TEST_URL = process.env.TEST_DATABASE_URL;
const HOUR = 3_600_000;

// ---------------------------------------------------------------------------
// In-memory TNT (contract shapes)
// ---------------------------------------------------------------------------

type Verdict = { isCurrent: boolean; blockReason: string; status: string | null };

const tnt = {
  down: false,
  /** members/summary fails with a non-TNT error (a bug, a broken connection pool…). */
  broken: false,
  /** While set, members/summary waits for it (a slow TNT). */
  hold: null as Promise<void> | null,
  /**
   * While set, the next members/summary call alone takes it: TNT answers with the verdict of
   * the moment it was asked, but the answer arrives only once this resolves (a late response).
   */
  lateAnswer: null as Promise<void> | null,
  summaryCalls: 0,
  members: new Map<string, { email: string; verdict: Verdict }>(),
  /** Emails TNT resolves to active staff (staff/resolve-email). */
  staff: new Map<string, string>(),
  reset() {
    this.down = false;
    this.broken = false;
    this.hold = null;
    this.lateAnswer = null;
    this.summaryCalls = 0;
    this.staff = new Map();
    this.members = new Map([
      ["m-current", { email: "current@example.com", verdict: { isCurrent: true, blockReason: "none", status: "active" } }],
      ["m-frozen", { email: "frozen@example.com", verdict: { isCurrent: true, blockReason: "none", status: "frozen" } }],
      ["m-expired", { email: "expired@example.com", verdict: { isCurrent: false, blockReason: "expired", status: "expired" } }],
      ["m-pending", { email: "pending@example.com", verdict: { isCurrent: false, blockReason: "pending_payment", status: null } }],
    ]);
  },
};

function summaryOf(id: string, verdict: Verdict): TntMemberSummary {
  return {
    member: { id, code: id.toUpperCase(), displayName: "Socia D.", status: "active" },
    homeGym: { id: "g1", name: "Sede Centro Demo", address: "Av. Ejemplo 100", district: "Distrito Demo" },
    membership: {
      isCurrent: verdict.isCurrent,
      blockReason: verdict.blockReason,
      current: verdict.status
        ? { planName: "Plan Demo", status: verdict.status, startDate: "2026-11-01", endDate: "2026-12-30", accessScope: "single_gym", gymNames: ["Sede Centro Demo"] }
        : null,
      scheduled: null,
    },
    freeze: verdict.status === "frozen" ? { active: true, startsOn: "2026-12-10", resumeOn: "2026-12-20", daysLeftThisMembership: 5 } : null,
    access: { qrPayload: id.toUpperCase(), qrFormat: "text" },
  };
}

describe.skipIf(!TEST_URL)("membership gate (real database, real currentUser, fake TNT)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let port: typeof import("@/server/tnt/port");
  let gatewayModule: typeof import("@/server/tnt/gateway");
  let currentUser: typeof import("@/server/users/currentUser");
  let membership: typeof import("@/server/tnt/membership");
  let blockedActions: typeof import("@/app/membresia-no-vigente/actions");
  let membershipActions: typeof import("@/app/membresia/actions");
  let friendActions: typeof import("@/app/amigos/actions");
  let linkActions: typeof import("@/app/vincular/actions");
  let chatRoute: typeof import("@/app/api/chat/route");
  let healthSyncRoute: typeof import("@/app/api/health/sync/route");
  let pushRoute: typeof import("@/app/api/push/subscription/route");

  function fakeGateway(): TntGateway {
    const unavailable = (op: string) => new port.TntError("unavailable", op);
    const notFound = (op: string) => new port.TntError("not_found", op, 404);
    return {
      kind: "test",
      async resolveMemberByEmail(email) {
        if (tnt.down) throw unavailable("members/resolve-email");
        const entry = [...tnt.members.entries()].find(([, m]) => m.email === email);
        if (!entry) throw notFound("members/resolve-email");
        return { id: entry[0], code: entry[0].toUpperCase(), firstName: "Socia", lastInitial: "D", status: "active", homeGym: { id: "g1", name: "Sede Centro Demo" } };
      },
      async getMemberSummary(id) {
        tnt.summaryCalls += 1;
        const late = tnt.lateAnswer;
        if (late) {
          tnt.lateAnswer = null;
          const m = tnt.members.get(id);
          if (!m) throw notFound("members/summary");
          const answer = summaryOf(id, { ...m.verdict });
          await late;
          return answer;
        }
        if (tnt.hold) await tnt.hold;
        if (tnt.broken) throw new Error("socket hang up");
        if (tnt.down) throw unavailable("members/summary");
        const m = tnt.members.get(id);
        if (!m) throw notFound("members/summary");
        return summaryOf(id, m.verdict);
      },
      requestLinkChallenge: () => Promise.reject(new port.TntError("disabled", "link/challenge")),
      verifyLinkChallenge: () => Promise.reject(new port.TntError("disabled", "link/verify")),
      emailLoginChallenge: () => Promise.reject(new port.TntError("disabled", "auth/email-challenge")),
      async resolveStaffByEmail(email) {
        if (tnt.down) throw unavailable("staff/resolve-email");
        const role = tnt.staff.get(email);
        if (!role) throw notFound("staff/resolve-email");
        return { id: `s-${email}`, role, active: true, gymIds: ["g1"], external: false, displayName: "Staff Demo" };
      },
      trainerMemberLookup: () => Promise.reject(new port.TntError("forbidden", "trainer/member-lookup", 403)),
      latestAccessEvent: () => Promise.resolve({ supported: false }),
      memberPhoto: () => Promise.resolve({ kind: "unsupported" }),
      getMemberVisits: () => Promise.resolve({ supported: false }),
    };
  }

  /** A user linked to `tntMemberId`, signed in. */
  async function linkedMember(email: string, tntMemberId: string): Promise<string> {
    const id = await createTestUser(email);
    await db.insert(schema.tntMemberLinks).values({ userId: id, tntMemberId, memberCode: tntMemberId.toUpperCase(), method: "email" });
    session.userId = id;
    return id;
  }

  const redirectOf = (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (e: Error) => (e.message.startsWith("REDIRECT:") ? e.message.slice("REDIRECT:".length) : `unexpected: ${e.message}`),
    );
  const chat = () => chatRoute.POST(new Request("http://localhost/api/chat", { method: "POST", body: JSON.stringify({ message: "hola" }) }));

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    schema = await import("@/db/schema");
    port = await import("@/server/tnt/port");
    gatewayModule = await import("@/server/tnt/gateway");
    currentUser = await import("@/server/users/currentUser");
    membership = await import("@/server/tnt/membership");
    blockedActions = await import("@/app/membresia-no-vigente/actions");
    membershipActions = await import("@/app/membresia/actions");
    friendActions = await import("@/app/amigos/actions");
    linkActions = await import("@/app/vincular/actions");
    chatRoute = await import("@/app/api/chat/route");
    healthSyncRoute = await import("@/app/api/health/sync/route");
    pushRoute = await import("@/app/api/push/subscription/route");
  });

  afterAll(async () => {
    gatewayModule?.setTntGatewayForTests(null);
    await closeDb?.();
  });

  beforeEach(async () => {
    // Auth on (password mode), no development login, never a Claude key.
    vi.stubEnv("AUTH_SECRET", "test-secret-membership-gate");
    vi.stubEnv("APP_PASSWORD", "test-password");
    vi.stubEnv("AUTH_GOOGLE_ID", "");
    vi.stubEnv("AUTH_GOOGLE_SECRET", "");
    vi.stubEnv("ADMIN_EMAILS", "boss@example.com");
    for (const key of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "COACH_USE_ANT_PROFILE"]) vi.stubEnv(key, "");
    tnt.reset();
    session.userId = null;
    await truncateTables("trainer_audit_log, tnt_identity_checks, invites");
    await db.execute(sql.raw("delete from users"));
    gatewayModule.setTntGatewayForTests(fakeGateway());
    await blockedActions.resetRecheckLimits();
    afterHook.scope = "request";
    afterHook.tasks = [];
    membership.resetMembershipRefreshesForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  /** Runs the queued `after` tasks (what Next does once the response is sent). */
  async function runAfterTasks(): Promise<void> {
    for (const task of afterHook.tasks.splice(0)) await task();
  }

  /** Stores a cached TNT answer for the member, `minutesAgo` old. */
  async function setCache(userId: string, tntMemberId: string, minutesAgo: number, verdict: Verdict) {
    await db.delete(schema.tntMembershipCache);
    const { access: _access, ...snapshot } = summaryOf(tntMemberId, verdict);
    void _access;
    await db
      .insert(schema.tntMembershipCache)
      .values({ userId, tntMemberId, summary: snapshot, fetchedAt: new Date(Date.now() - minutesAgo * 60_000) });
  }
  const cachedRow = async (userId: string) => (await db.select().from(schema.tntMembershipCache).where(sql`user_id = ${userId}`))[0];
  const CURRENT: Verdict = { isCurrent: true, blockReason: "none", status: "active" };
  const EXPIRED: Verdict = { isCurrent: false, blockReason: "expired", status: "expired" };

  // -------------------------------------------------------------------------

  it("current and frozen members use the app; TNT's verdict is cached for 12 minutes", async () => {
    await linkedMember("current@example.com", "m-current");
    expect((await currentUser.requireUser()).email).toBe("current@example.com");
    expect(await currentUser.getCurrentUser()).not.toBeNull();
    const calls = tnt.summaryCalls;
    await currentUser.requireUser();
    expect(tnt.summaryCalls).toBe(calls);

    await linkedMember("frozen@example.com", "m-frozen");
    expect((await currentUser.requireUser()).email).toBe("frozen@example.com");
    expect((await chat()).status).toBe(200);
  });

  it("expired: pages and server actions redirect to the blocking screen, API routes answer 403, data is kept", async () => {
    const id = await linkedMember("expired@example.com", "m-expired");
    await db.insert(schema.workouts).values({ userId: id, performedOn: "2026-12-01", title: "Pierna" });

    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "expired", snapshot: { homeGym: { name: "Sede Centro Demo" } } });
    expect(await redirectOf(currentUser.requireUser())).toBe("/membresia-no-vigente");
    expect(await currentUser.getCurrentUser()).toBeNull();

    // Server actions go through requireUser: nothing changes.
    expect(await redirectOf(friendActions.changeDisplayNameAction("Otro nombre"))).toBe("/membresia-no-vigente");
    expect(await redirectOf(membershipActions.refreshMembershipAction())).toBe("/membresia-no-vigente");
    const [row] = await db.select().from(schema.users).where(sql`id = ${id}`);
    expect(row!.name).toBe("expired");

    // API routes: the coach refuses with 403 (never reaching Claude). Health sync is turned
    // off by the gym, so it answers 404 for everyone (never reaching Google).
    const coach = await chat();
    expect(coach.status).toBe(403);
    expect(await coach.json()).toEqual({ error: "membership_inactive", reason: "expired" });
    expect((await healthSyncRoute.POST()).status).toBe(404);

    // The blocking screen and its re-check stay reachable; nothing was deleted.
    expect(await currentUser.requireSignedInUser()).toMatchObject({ status: "membership-blocked" });
    expect(await db.select().from(schema.workouts).where(sql`user_id = ${id}`)).toHaveLength(1);
    expect(await db.select().from(schema.tntMemberLinks).where(sql`user_id = ${id}`)).toHaveLength(1);
  });

  it("a blocked member can still remove their own phone subscription (never add one, never someone else's)", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", `B${"A".repeat(86)}`);
    vi.stubEnv("VAPID_PRIVATE_KEY", "A".repeat(43));
    vi.stubEnv("VAPID_SUBJECT", "mailto:push@example.com");
    const other = await createTestUser("someone@example.com");
    const id = await linkedMember("expired@example.com", "m-expired");
    const mine = "https://push.example.com/send/mine";
    const theirs = "https://push.example.com/send/theirs";
    const keys = { p256dh: `B${"A".repeat(86)}`, auth: "A".repeat(22) };
    await db.insert(schema.pushSubscriptions).values([
      { userId: id, endpoint: mine, ...keys },
      { userId: other, endpoint: theirs, ...keys },
    ]);
    const call = (method: "POST" | "DELETE", body: unknown) =>
      pushRoute[method](
        new Request("http://localhost/api/push/subscription", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      );
    const endpoints = async () => (await db.select({ endpoint: schema.pushSubscriptions.endpoint }).from(schema.pushSubscriptions)).map((r) => r.endpoint).sort();

    const add = await call("POST", { subscription: { endpoint: "https://push.example.com/send/new", keys } });
    expect(add.status).toBe(403);
    expect(await add.json()).toMatchObject({ error: "membership_inactive" });

    expect((await call("DELETE", { endpoint: theirs })).status).toBe(200);
    expect(await endpoints()).toEqual([mine, theirs].sort());
    expect((await call("DELETE", { endpoint: mine })).status).toBe(200);
    expect(await endpoints()).toEqual([theirs]);

    session.userId = null;
    expect((await call("DELETE", { endpoint: theirs })).status).toBe(401);
    expect(await endpoints()).toEqual([theirs]);
  });

  it("pending payment and a member TNT no longer knows are blocked with their reason", async () => {
    await linkedMember("pending@example.com", "m-pending");
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "pending_payment" });
    await linkedMember("gone@example.com", "m-gone");
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "no_membership" });
  });

  it("TNT down: verified current in the last 24 h keeps access; beyond it (or never verified) blocked as unverified", async () => {
    const id = await linkedMember("current@example.com", "m-current");
    const setCache = async (hoursAgo: number, verdict: Verdict) => {
      await db.delete(schema.tntMembershipCache);
      const { access: _access, ...snapshot } = summaryOf("m-current", verdict);
      void _access;
      await db.insert(schema.tntMembershipCache).values({ userId: id, tntMemberId: "m-current", summary: snapshot, fetchedAt: new Date(Date.now() - hoursAgo * HOUR) });
    };
    tnt.down = true;
    await setCache(2, { isCurrent: true, blockReason: "none", status: "active" });
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    await setCache(25, { isCurrent: true, blockReason: "none", status: "active" });
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "unverified" });
    await db.delete(schema.tntMembershipCache);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "unverified" });
    expect((await chat()).status).toBe(403);
  });

  it("bypass: admins, trainers, TNT staff and manual invites are never gated", async () => {
    const admin = await linkedMember("boss@example.com", "m-expired");
    expect((await currentUser.requireUser()).id).toBe(admin);

    const invited = await linkedMember("tester@example.com", "m-pending");
    await db.insert(schema.invites).values({ email: "tester@example.com" });
    expect((await currentUser.requireUser()).id).toBe(invited);

    const trainer = await linkedMember("coach@example.com", "m-gone");
    await db.insert(schema.trainerProfiles).values({ userId: trainer, source: "admin", gymIds: ["g1"] });
    expect((await currentUser.requireUser()).id).toBe(trainer);

    const staff = await linkedMember("desk@example.com", "m-expired-2");
    await db.insert(schema.tntIdentityChecks).values({ email: "desk@example.com", memberId: null, memberActive: false, staffId: "s-9", staffActive: true, staffRole: "receptionist" });
    expect((await currentUser.requireUser()).id).toBe(staff);
  });

  it("bypass is re-verified: a staff answer older than 24 h is asked again, a trainer needs a verification within 72 h", async () => {
    const ago = (hours: number) => new Date(Date.now() - hours * HOUR);
    // One expired TNT member per person (a member can be linked to one account only).
    let n = 0;
    const expiredMember = () => {
      const id = `m-expired-${(n += 1)}`;
      tnt.members.set(id, { email: `${id}@example.com`, verdict: { isCurrent: false, blockReason: "expired", status: "expired" } });
      return id;
    };
    const staffCheck = (email: string, hoursAgo: number) =>
      db.insert(schema.tntIdentityChecks).values({ email, memberId: null, memberActive: false, staffId: "s-9", staffActive: true, staffRole: "receptionist", checkedAt: ago(hoursAgo) });

    // Deactivated in TNT since the last sign-in (cached staffActive is 25 h old) and the membership expired: blocked.
    await linkedMember("former.desk@example.com", expiredMember());
    await staffCheck("former.desk@example.com", 25);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "expired" });
    const [rechecked] = await db.select().from(schema.tntIdentityChecks).where(sql`email = 'former.desk@example.com'`);
    expect(rechecked).toMatchObject({ staffActive: false });
    expect(rechecked!.checkedAt.getTime()).toBeGreaterThan(Date.now() - HOUR);

    // Still staff in TNT: the re-check confirms the bypass.
    tnt.staff.set("desk2@example.com", "receptionist");
    const desk2 = await linkedMember("desk2@example.com", expiredMember());
    await staffCheck("desk2@example.com", 25);
    expect((await currentUser.requireUser()).id).toBe(desk2);

    // TNT down: a staff answer within 72 h still counts, an older one does not.
    tnt.down = true;
    const desk3 = await linkedMember("desk3@example.com", expiredMember());
    await staffCheck("desk3@example.com", 30);
    expect((await currentUser.requireUser()).id).toBe(desk3);
    await linkedMember("desk4@example.com", expiredMember());
    await staffCheck("desk4@example.com", 80);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "unverified" });

    // A TNT trainer not verified for 80 h while TNT is down: the role is out of grace, so no bypass.
    const coach = await linkedMember("old.coach@example.com", expiredMember());
    await db.insert(schema.trainerProfiles).values({ userId: coach, source: "tnt", tntStaffId: "s-1", gymIds: ["g1"], verifiedAt: ago(80), grantedAt: ago(200) });
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "unverified" });
    // Within the 72 h grace it still counts.
    await db.update(schema.trainerProfiles).set({ verifiedAt: ago(30) }).where(sql`user_id = ${coach}`);
    expect((await currentUser.requireUser()).id).toBe(coach);

    // TNT back and the person is no longer a trainer: the role is revoked and the gate applies.
    tnt.down = false;
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "expired" });
    expect((await db.select().from(schema.trainerProfiles).where(sql`user_id = ${coach}`))[0]!.revokedAt).not.toBeNull();
  });

  it("unlinked TNT member: link first (only the linking flow is reachable), then the gate applies", async () => {
    const id = await createTestUser("expired@example.com");
    session.userId = id;
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "link-required" });
    expect(await redirectOf(currentUser.requireUser())).toBe("/vincular");
    const coach = await chat();
    expect(coach.status).toBe(403);
    expect(await coach.json()).toEqual({ error: "link_required" });

    // The linking actions accept them ("¿Eres tú?" → yes).
    // Linked but expired: the client shows "Cuenta vinculada" and the blocking screen, not the QR promise.
    expect(await linkActions.confirmEmailLinkAction()).toEqual({ ok: true, data: { membershipAllowed: false } });
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "expired" });
  });

  it("'Ya pagué, volver a comprobar' asks TNT now and lets the member in once TNT says current", async () => {
    await linkedMember("expired@example.com", "m-expired");
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked" });

    // Still unpaid.
    expect(await blockedActions.recheckMembershipAction()).toMatchObject({ ok: true, data: { allowed: false, message: expect.stringMatching(/no vigente/) } });
    // Paid at reception: TNT says current now (within the 12 min cache: the re-check forces TNT).
    tnt.members.get("m-expired")!.verdict = { isCurrent: true, blockReason: "none", status: "active" };
    const calls = tnt.summaryCalls;
    expect(await blockedActions.recheckMembershipAction()).toEqual({ ok: true, data: { allowed: true, message: null } });
    expect(tnt.summaryCalls).toBeGreaterThan(calls);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });

    // TNT down during a re-check: says so instead of "not paid".
    tnt.members.get("m-expired")!.verdict = { isCurrent: false, blockReason: "expired", status: "expired" };
    await db.delete(schema.tntMembershipCache);
    tnt.down = true;
    expect(await blockedActions.recheckMembershipAction()).toMatchObject({ ok: true, data: { allowed: false, message: expect.stringMatching(/No pudimos consultar/) } });

    // Rate limited.
    for (let i = 0; i < 6; i += 1) await blockedActions.recheckMembershipAction();
    expect(await blockedActions.recheckMembershipAction()).toMatchObject({ ok: false, error: expect.stringMatching(/Espera unos minutos/) });
  });

  it("people the gate does not concern (not linked, not a TNT member) and anonymous requests", async () => {
    const id = await createTestUser("friend@example.com");
    await db.insert(schema.invites).values({ email: "friend@example.com" });
    session.userId = id;
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    session.userId = null;
    expect(await currentUser.resolveCurrentUser()).toEqual({ status: "anonymous" });
    expect((await chat()).status).toBe(401);
  });

  // -------------------------------------------------------------------------
  // Stale-while-revalidate of a current verdict
  // -------------------------------------------------------------------------

  it("stale but current within grace: allowed from the cache without asking TNT, one refresh after the response", async () => {
    const id = await linkedMember("current@example.com", "m-current");
    await setCache(id, "m-current", 20, CURRENT);
    // A slow TNT would not delay the request: it is not asked inline at all.
    tnt.hold = new Promise(() => {});
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    expect(tnt.summaryCalls).toBe(0);
    expect(afterHook.tasks).toHaveLength(1);

    // The refresh writes the new snapshot: the next request decides on the fresh cache.
    tnt.hold = null;
    await runAfterTasks();
    expect(tnt.summaryCalls).toBe(1);
    expect((await cachedRow(id))!.fetchedAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    expect(tnt.summaryCalls).toBe(1);
    expect(afterHook.tasks).toHaveLength(0);
  });

  it("concurrent requests of the same member schedule a single refresh, also while it runs", async () => {
    const id = await linkedMember("current@example.com", "m-current");
    await setCache(id, "m-current", 20, CURRENT);
    const results = await Promise.all(Array.from({ length: 5 }, () => currentUser.resolveCurrentUser()));
    expect(results.every((r) => r.status === "ok")).toBe(true);
    expect(afterHook.tasks).toHaveLength(1);
    expect(tnt.summaryCalls).toBe(0);

    // Running (TNT slow): new requests still use the cache and do not schedule another.
    let releaseTnt!: () => void;
    tnt.hold = new Promise((resolve) => (releaseTnt = resolve));
    const running = runAfterTasks();
    await vi.waitFor(() => expect(tnt.summaryCalls).toBe(1));
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    expect(afterHook.tasks).toHaveLength(0);
    releaseTnt();
    await running;
    expect(tnt.summaryCalls).toBe(1);

    // Another member is not held back by the first one's refresh.
    const other = await linkedMember("frozen@example.com", "m-frozen");
    await setCache(other, "m-frozen", 20, { isCurrent: true, blockReason: "none", status: "frozen" });
    await currentUser.resolveCurrentUser();
    expect(afterHook.tasks).toHaveLength(1);
  });

  it("a background refresh that finds the membership no longer current blocks the next request", async () => {
    const id = await linkedMember("current@example.com", "m-current");
    await setCache(id, "m-current", 20, CURRENT);
    tnt.members.get("m-current")!.verdict = EXPIRED;
    // This request still uses the last current verdict.
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    await runAfterTasks();
    const calls = tnt.summaryCalls;
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "expired" });
    expect(await redirectOf(currentUser.requireUser())).toBe("/membresia-no-vigente");
    expect((await chat()).status).toBe(403);
    expect(tnt.summaryCalls).toBe(calls);

    // A member TNT no longer knows: the refresh drops the cache and the next request is blocked.
    const gone = await linkedMember("gone@example.com", "m-gone-later");
    tnt.members.set("m-gone-later", { email: "gone@example.com", verdict: CURRENT });
    await setCache(gone, "m-gone-later", 20, CURRENT);
    tnt.members.delete("m-gone-later");
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    await runAfterTasks();
    expect(await cachedRow(gone)).toBeUndefined();
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "no_membership" });
  });

  it("a background refresh answered before a newer blocked check never overwrites it when it lands late", async () => {
    const id = await linkedMember("current@example.com", "m-current");
    await setCache(id, "m-current", 20, CURRENT);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    expect(afterHook.tasks).toHaveLength(1);

    // The background refresh asks TNT, which says current, but its answer is held in flight.
    let deliverLate!: () => void;
    tnt.lateAnswer = new Promise((resolve) => (deliverLate = resolve));
    const running = runAfterTasks();
    await vi.waitFor(() => expect(tnt.summaryCalls).toBe(1));

    // Meanwhile the membership ends and a forced re-check stores TNT's blocked answer.
    await new Promise((resolve) => setTimeout(resolve, 5));
    tnt.members.get("m-current")!.verdict = EXPIRED;
    expect(await blockedActions.recheckMembershipAction()).toMatchObject({ ok: true, data: { allowed: false } });
    expect(tnt.summaryCalls).toBe(2);
    const blockedAt = (await cachedRow(id))!.fetchedAt.getTime();

    // The older "current" answer lands last: the newer blocked snapshot stays.
    deliverLate();
    await running;
    const row = (await cachedRow(id))!;
    expect(row.fetchedAt.getTime()).toBe(blockedAt);
    expect((row.summary as { membership: { isCurrent: boolean } }).membership.isCurrent).toBe(false);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "expired" });
    expect(tnt.summaryCalls).toBe(2);
  });

  it("stale and blocked: TNT is asked inline, so a member who just paid gets in at once", async () => {
    const id = await linkedMember("expired@example.com", "m-expired");
    await setCache(id, "m-expired", 20, EXPIRED);
    tnt.members.get("m-expired")!.verdict = CURRENT;
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    expect(tnt.summaryCalls).toBe(1);
    expect(afterHook.tasks).toHaveLength(0);

    // Still unpaid: blocked inline too.
    await setCache(id, "m-expired", 20, EXPIRED);
    tnt.members.get("m-expired")!.verdict = EXPIRED;
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "expired" });
    expect(tnt.summaryCalls).toBe(2);
    expect(afterHook.tasks).toHaveLength(0);
  });

  it("current but beyond the grace window: TNT is asked inline", async () => {
    const id = await linkedMember("current@example.com", "m-current");
    await setCache(id, "m-current", 25 * 60, CURRENT);
    tnt.members.get("m-current")!.verdict = EXPIRED;
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "expired" });
    expect(tnt.summaryCalls).toBe(1);
    expect(afterHook.tasks).toHaveLength(0);

    tnt.members.get("m-current")!.verdict = CURRENT;
    await setCache(id, "m-current", 25 * 60, CURRENT);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    expect(tnt.summaryCalls).toBe(2);
    expect(afterHook.tasks).toHaveLength(0);
  });

  it("the re-check always asks TNT live, never the background path", async () => {
    const id = await linkedMember("current@example.com", "m-current");
    await setCache(id, "m-current", 20, CURRENT);
    tnt.members.get("m-current")!.verdict = EXPIRED;
    expect(await blockedActions.recheckMembershipAction()).toMatchObject({ ok: true, data: { allowed: false } });
    expect(tnt.summaryCalls).toBe(1);
    // Resolving the user (before the re-check) scheduled a refresh; the live answer makes it a no-op.
    await runAfterTasks();
    expect(tnt.summaryCalls).toBe(1);

    // Within the 12 min cache as well.
    tnt.members.get("m-current")!.verdict = CURRENT;
    expect(await blockedActions.recheckMembershipAction()).toEqual({ ok: true, data: { allowed: true, message: null } });
    expect(tnt.summaryCalls).toBe(2);
  });

  it("a failed background refresh never throws, logs no member data, and keeps the grace rule", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const id = await linkedMember("current@example.com", "m-current");
    await setCache(id, "m-current", 20, CURRENT);
    const fetchedAt = (await cachedRow(id))!.fetchedAt;

    // TNT down: the refresh records the failure; the verdict (20 min old) keeps access.
    tnt.down = true;
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    await expect(runAfterTasks()).resolves.toBeUndefined();
    const failed = (await cachedRow(id))!;
    expect(failed.fetchedAt.getTime()).toBe(fetchedAt.getTime());
    expect(failed.lastErrorAt).not.toBeNull();
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    // The slot was released: the next request schedules a new refresh.
    expect(afterHook.tasks).toHaveLength(1);

    // An unexpected error: still caught, logged without anything about the member.
    tnt.down = false;
    tnt.broken = true;
    await expect(runAfterTasks()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith("[tnt] background membership refresh failed:", "error");
    const logged = JSON.stringify(warn.mock.calls);
    for (const secret of ["M-CURRENT", "m-current", id, "current@example.com"]) expect(logged).not.toContain(secret);

    // Beyond the grace window and TNT still failing: blocked as unverified (asked inline).
    await setCache(id, "m-current", 25 * 60, CURRENT);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "unverified" });
  });

  it("outside a request scope (no `after`), the stale verdict is checked inline", async () => {
    afterHook.scope = "none";
    const id = await linkedMember("current@example.com", "m-current");
    await setCache(id, "m-current", 20, CURRENT);
    tnt.members.get("m-current")!.verdict = EXPIRED;
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "membership-blocked", reason: "expired" });
    expect(tnt.summaryCalls).toBe(1);

    // The failed scheduling did not keep the member's slot.
    afterHook.scope = "request";
    tnt.members.get("m-current")!.verdict = CURRENT;
    await setCache(id, "m-current", 20, CURRENT);
    expect(await currentUser.resolveCurrentUser()).toMatchObject({ status: "ok" });
    expect(afterHook.tasks).toHaveLength(1);
  });
});
