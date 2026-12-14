/**
 * Gym attendance against a real Postgres (runs only with TEST_DATABASE_URL; the database is
 * wiped). TNT itself is NEVER called: the real HttpTntGateway talks to an in-memory fake of the
 * contract (GET members/:id/visits, GET members/:id/access-events/latest) through a mocked fetch.
 *
 * Covers: only linked members sync; the 10-minute throttle; the incremental window (400 days
 * until TNT first answers, then from a week before the last answered sync); dates are stored once, only
 * dates, never after today; a TNT without the route, an unknown member or TNT down are quiet
 * "no data"; the default goal (routine days, or 3) and goal changes from the current week on;
 * visit and attendance-streak achievements (idempotent, also for long histories); visit XP in
 * the player level without one achievement per visit; the /acceso welcome recording a granted
 * entry right away; and the coach summary carrying counts only.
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
    requireUser: async () => {
      if (!session.user) throw new Error("no session");
      return session.user;
    },
    requireApiUser: async () => (session.user ? { user: session.user } : { response: NextResponse.json({ error: "No autorizado" }, { status: 401 }) }),
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TEST_URL = process.env.TEST_DATABASE_URL;
const SECRET = "test-integration-secret";
const PREFIX = "/api/integrations/jamgym/v1/";
/** Wednesday 2026-12-16, noon in Lima. */
const NOW = new Date("2026-12-16T17:00:00Z");
const TODAY = "2026-12-16";

interface FakeEvent {
  id: string;
  occurredAt: string;
  outcome: "granted" | "denied";
  reason: string | null;
  gymName: string | null;
}

const tnt = {
  down: false,
  /** A TNT deployed before the visits route: a plain 404 for that path. */
  withoutVisitsRoute: false,
  calls: [] as string[],
  visits: new Map<string, string[]>(),
  events: new Map<string, FakeEvent | null>(),
  reset() {
    this.down = false;
    this.withoutVisitsRoute = false;
    this.calls = [];
    this.visits = new Map([["m-ana", []]]);
    this.events = new Map([["m-ana", null]]);
  },
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

async function fakeTntFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (!url.pathname.startsWith(PREFIX)) return new Response("404 Not Found", { status: 404 });
  const path = url.pathname.slice(PREFIX.length);
  tnt.calls.push(`${init?.method ?? "GET"} ${path}${url.search}`);
  if ((init?.headers as Record<string, string>)["x-tnt-jamgym-secret"] !== SECRET) return json(401, {});
  if (tnt.down) return json(503, {});
  const visits = /^members\/([^/]+)\/visits$/.exec(path);
  if (visits) {
    if (tnt.withoutVisitsRoute) return new Response("404 Not Found", { status: 404 });
    const id = decodeURIComponent(visits[1]!);
    if (!tnt.visits.has(id)) return json(404, { error: "not_found" });
    const from = url.searchParams.get("from") ?? "0000-00-00";
    // Extra fields a careless TNT might add: the app must drop them.
    return json(200, { visits: tnt.visits.get(id)!.filter((d) => d >= from), qrPayload: "TNT0001", doors: ["door-7"] });
  }
  const latest = /^members\/([^/]+)\/access-events\/latest$/.exec(path);
  if (latest) {
    const id = decodeURIComponent(latest[1]!);
    if (!tnt.events.has(id)) return json(404, { error: "not_found" });
    return json(200, { event: tnt.events.get(id) });
  }
  return new Response("404 Not Found", { status: 404 });
}

/** `n` consecutive days from `start` (YYYY-MM-DD). */
function days(start: string, n: number): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  for (let i = 0; i < n; i++) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Monday, Tuesday and Wednesday of each ISO week from the Monday `start`, `weeks` weeks. */
function threePerWeek(start: string, weeks: number): string[] {
  return Array.from({ length: weeks }, (_, w) => days(start, w * 7 + 3).slice(w * 7)).flat();
}

describe.skipIf(!TEST_URL)("gym attendance (real database, mocked TNT)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let gatewayModule: typeof import("@/server/tnt/gateway");
  let httpGateway: typeof import("@/server/tnt/httpGateway");
  let breaker: typeof import("@/server/tnt/circuitBreaker");
  let attendance: typeof import("@/server/attendance/service");
  let gamification: typeof import("@/server/gamification/service");
  let athlete: typeof import("@/server/athlete/service");
  let users: typeof import("@/server/users/service");
  let actions: typeof import("@/app/perfil/actions");
  let route: typeof import("@/app/api/access-events/latest/route");
  let gateway: import("@/server/tnt/httpGateway").HttpTntGateway;
  const consoleLines: string[] = [];

  const link = (userId: string, tntMemberId: string) =>
    db.insert(schema.tntMemberLinks).values({ userId, tntMemberId, memberCode: tntMemberId.toUpperCase(), method: "email" });
  const storedVisits = async (userId: string) =>
    (await db.select().from(schema.gymVisits).where(sql`${schema.gymVisits.userId} = ${userId}`).orderBy(schema.gymVisits.visitDate)).map((r) => r.visitDate);
  const storedGoals = async (userId: string) =>
    db
      .select({ weeklyGoal: schema.attendanceGoals.weeklyGoal, effectiveWeek: schema.attendanceGoals.effectiveWeek })
      .from(schema.attendanceGoals)
      .where(sql`${schema.attendanceGoals.userId} = ${userId}`)
      .orderBy(schema.attendanceGoals.effectiveWeek);
  const codes = async (userId: string) =>
    (await db.select({ code: schema.achievements.code }).from(schema.achievements).where(sql`${schema.achievements.userId} = ${userId}`)).map((r) => r.code).sort();
  /** Moves the app clock forward (JS Date only; the database clock stays real). */
  const advance = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    schema = await import("@/db/schema");
    gatewayModule = await import("@/server/tnt/gateway");
    httpGateway = await import("@/server/tnt/httpGateway");
    breaker = await import("@/server/tnt/circuitBreaker");
    attendance = await import("@/server/attendance/service");
    gamification = await import("@/server/gamification/service");
    athlete = await import("@/server/athlete/service");
    users = await import("@/server/users/service");
    actions = await import("@/app/perfil/actions");
    route = await import("@/app/api/access-events/latest/route");
  });

  afterAll(async () => {
    gatewayModule?.setTntGatewayForTests(null);
    await closeDb?.();
  });

  beforeEach(async () => {
    vi.stubEnv("APP_TIMEZONE", "America/Lima");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    tnt.reset();
    session.user = null;
    consoleLines.length = 0;
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        consoleLines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
      });
    }
    await truncateTables();
    gateway = new httpGateway.HttpTntGateway({
      baseUrl: "http://tnt.test",
      secret: SECRET,
      fetch: fakeTntFetch as typeof fetch,
      timeoutMs: 500,
      retryDelayMs: 1,
      // A long cooldown: the throttle tests move the clock by 10-minute steps.
      breaker: breaker.createCircuitBreaker({ threshold: 2, cooldownMs: 24 * 3_600_000 }),
      log: (m) => consoleLines.push(m),
    });
    gatewayModule.setTntGatewayForTests(gateway);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("only linked members sync, at most once per 10 minutes, incrementally", async () => {
    const solo = await createTestUser("solo@example.com");
    expect(await attendance.syncVisits(solo)).toBe("unlinked");
    expect(await attendance.getAttendance(solo)).toBeNull();
    expect(tnt.calls).toHaveLength(0);

    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    tnt.visits.set("m-ana", ["2026-12-01", "2026-12-02", "2026-12-14", "2026-12-14"]);
    expect(await attendance.syncVisits(ana)).toBe("synced");
    // First sync: the last 400 days.
    expect(tnt.calls).toEqual(["GET members/m-ana/visits?from=2025-11-11"]);
    expect(await storedVisits(ana)).toEqual(["2026-12-01", "2026-12-02", "2026-12-14"]);

    // Within 10 minutes: no TNT call.
    advance(9 * 60_000);
    expect(await attendance.syncVisits(ana)).toBe("throttled");
    expect(tnt.calls).toHaveLength(1);

    // After 10 minutes: from a week before the last answered sync; repeated dates are stored once.
    advance(60_000 + 1);
    tnt.visits.set("m-ana", ["2026-12-01", "2026-12-02", "2026-12-14", "2026-12-15", "2026-12-16"]);
    expect(await attendance.syncVisits(ana)).toBe("synced");
    expect(tnt.calls[1]).toBe("GET members/m-ana/visits?from=2026-12-09");
    expect(await storedVisits(ana)).toEqual(["2026-12-01", "2026-12-02", "2026-12-14", "2026-12-15", "2026-12-16"]);

    // Two page loads at once ask TNT once.
    advance(10 * 60_000 + 1);
    const both = await Promise.all([attendance.syncVisits(ana), attendance.syncVisits(ana)]);
    expect(both.sort()).toEqual(["synced", "throttled"]);
    expect(tnt.calls).toHaveLength(3);
  });

  it("stores only dates inside the asked window and never after today; nothing else from TNT", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    tnt.visits.set("m-ana", ["2026-12-10", "2026-12-17", "2027-01-01"]);
    expect(await attendance.syncVisits(ana)).toBe("synced");
    expect(await storedVisits(ana)).toEqual(["2026-12-10"]);
    const rows = await db.execute(sql`select row_to_json(t)::text as j from gym_visits t`);
    expect(Object.keys(JSON.parse(String((rows[0] as { j: string }).j))).sort()).toEqual(["created_at", "user_id", "visit_date"]);
    const dump = JSON.stringify(await db.execute(sql`select * from users`));
    expect(dump).not.toMatch(/TNT0001|door-7/);
  });

  it("a TNT without the route, an unknown member or TNT down are a quiet 'no data'", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");

    tnt.withoutVisitsRoute = true;
    expect(await attendance.syncVisits(ana)).toBe("unsupported");
    expect(gateway.breaker.state()).toBe("closed");

    advance(10 * 60_000 + 1);
    tnt.withoutVisitsRoute = false;
    tnt.visits.delete("m-ana");
    expect(await attendance.syncVisits(ana)).toBe("unsupported");

    advance(10 * 60_000 + 1);
    tnt.down = true;
    expect(await attendance.syncVisits(ana)).toBe("unavailable");
    // The circuit breaker is respected: once open, no request reaches TNT.
    advance(10 * 60_000 + 1);
    const before = tnt.calls.length;
    expect(await attendance.syncVisits(ana)).toBe("unavailable");
    expect(tnt.calls.length).toBe(before);

    // Never throws in the background and never logs member data.
    advance(10 * 60_000 + 1);
    await expect(attendance.syncVisitsInBackground(ana)).resolves.toBeUndefined();
    expect(await storedVisits(ana)).toEqual([]);
    expect(consoleLines.join("\n")).not.toMatch(/m-ana|ana@example/);
    // The page still renders the (empty) attendance.
    expect(await attendance.getAttendance(ana)).toMatchObject({ hasVisits: false, totalVisits: 0, streakWeeks: 0 });
  });

  it("the default goal is the active routine's days (1..6) or 3, effective for all history", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    const day = (dayOfWeek: number) => ({ dayOfWeek, title: "Día", exercises: [] });
    await db.insert(schema.routines).values({ userId: ana, name: "Rutina", active: true, days: [1, 2, 4, 5].map(day) });
    expect(await attendance.getAttendance(ana, TODAY)).toMatchObject({ weeklyGoal: 4 });
    expect(await storedGoals(ana)).toEqual([{ weeklyGoal: 4, effectiveWeek: "1970-01-05" }]);

    const beto = await createTestUser("beto@example.com");
    await link(beto, "m-beto");
    expect(await attendance.getAttendance(beto, TODAY)).toMatchObject({ weeklyGoal: 3 });

    const caro = await createTestUser("caro@example.com");
    await link(caro, "m-caro");
    await db.insert(schema.routines).values({ userId: caro, name: "Todos los días", active: true, days: [1, 2, 3, 4, 5, 6, 7].map(day) });
    expect(await attendance.getAttendance(caro, TODAY)).toMatchObject({ weeklyGoal: 6 });
  });

  it("changing the goal applies from the current week; past weeks keep theirs; invalid goals are refused", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    session.user = users.toAppUser((await users.getUserById(ana))!);
    // Two visits a week for three weeks and two this week; default goal 3.
    tnt.visits.set("m-ana", ["2026-11-23", "2026-11-24", "2026-11-30", "2026-12-01", "2026-12-07", "2026-12-08", "2026-12-14", "2026-12-15"]);
    await attendance.syncVisits(ana);
    expect(await attendance.getAttendance(ana, TODAY)).toMatchObject({ weeklyGoal: 3, streakWeeks: 0, visitsThisWeek: 2 });

    for (const bad of [0, 8, 2.5, Number.NaN]) {
      expect(await actions.setAttendanceGoalAction(bad)).toEqual({ ok: false, error: attendance.INVALID_GOAL_MESSAGE });
    }
    expect(await actions.setAttendanceGoalAction(4)).toEqual({ ok: true, data: { unlocked: [] } });
    expect(await actions.setAttendanceGoalAction(2)).toEqual({ ok: true, data: { unlocked: [] } });
    // One row for this week (the second change replaced the first); history keeps the default.
    expect(await storedGoals(ana)).toEqual([
      { weeklyGoal: 3, effectiveWeek: "1970-01-05" },
      { weeklyGoal: 2, effectiveWeek: "2026-12-14" },
    ]);
    // Only this week meets the new goal: earlier weeks were judged against 3.
    expect(await attendance.getAttendance(ana, TODAY)).toMatchObject({ weeklyGoal: 2, currentWeekMet: true, streakWeeks: 1 });
    // Next week the goal is still 2.
    expect(await attendance.getAttendance(ana, "2026-12-21")).toMatchObject({ weeklyGoal: 2 });

    session.user = null;
    await expect(actions.setAttendanceGoalAction(3)).rejects.toThrow("no session");
  });

  it("visit and attendance-streak achievements are awarded once; visit XP is counted without one row per visit", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    // Five full weeks of three visits (11-09 … 12-07) and two this week: 17 visits.
    tnt.visits.set("m-ana", [...threePerWeek("2026-11-09", 5), "2026-12-14", "2026-12-15"]);
    const levelBefore = await gamification.getPlayerLevel(ana);
    expect(levelBefore.xp).toBe(0);

    await attendance.syncVisits(ana);
    expect(await codes(ana)).toEqual(["attendance_streak:4", "visits:10"]);
    const summary = await attendance.getAttendance(ana, TODAY);
    expect(summary).toMatchObject({ totalVisits: 17, streakWeeks: 5, visitsThisMonth: 7, visitsThisWeek: 2 });

    // Player XP = achievements' XP + 10 per visit date (no skill XP here).
    const achievementXp = (await gamification.getAchievementTotals(ana)).xp;
    expect(achievementXp).toBe(50 + 40);
    expect((await gamification.getPlayerLevel(ana)).xp).toBe(achievementXp + 17 * 10);

    // Syncing again awards nothing new.
    advance(10 * 60_000 + 1);
    await attendance.syncVisits(ana);
    expect(await codes(ana)).toEqual(["attendance_streak:4", "visits:10"]);
  });

  it("long histories: 400 days of visits are imported whole and the streak is not capped", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    // Monday 2025-11-17 to Wednesday 2026-12-16, three days every week: 57 met weeks.
    tnt.visits.set("m-ana", threePerWeek("2025-11-17", 57));
    await attendance.syncVisits(ana);
    const summary = await attendance.getAttendance(ana, TODAY);
    expect(summary).toMatchObject({ totalVisits: 171, streakWeeks: 57, bestStreakWeeks: 57, currentWeekMet: true });
    expect(await codes(ana)).toEqual([
      "attendance_streak:12",
      "attendance_streak:26",
      "attendance_streak:4",
      "attendance_streak:52",
      "attendance_streak:8",
      "visits:10",
      "visits:100",
      "visits:25",
      "visits:50",
    ]);
  });

  it("the /acceso welcome records a granted entry's date right away; denials record nothing", async () => {
    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    session.user = users.toAppUser((await users.getUserById(ana))!);
    const poll = async () => (await route.GET(new Request("http://localhost/api/access-events/latest"))).json();
    // 04:00 on the 16th in Lima.
    vi.setSystemTime(new Date("2026-12-16T09:00:00Z"));

    tnt.events.set("m-ana", { id: "den_secret_1", occurredAt: "2026-12-16T03:50:00-05:00", outcome: "denied", reason: "Tu membresía está congelada.", gymName: "Sede Uno" });
    await poll();
    expect(await storedVisits(ana)).toEqual([]);

    advance(5_000);
    // 23:30 in Lima on the 15th is still the 15th there (04:30 UTC on the 16th).
    tnt.events.set("m-ana", { id: "att_secret_2", occurredAt: "2026-12-16T04:30:00Z", outcome: "granted", reason: null, gymName: "Sede Uno" });
    expect(await poll()).toMatchObject({ supported: true, event: { id: "att_secret_2", outcome: "granted" } });
    expect(await storedVisits(ana)).toEqual(["2026-12-15"]);

    advance(5_000);
    tnt.events.set("m-ana", { id: "att_secret_3", occurredAt: "2026-12-16T03:55:00-05:00", outcome: "granted", reason: null, gymName: "Sede Uno" });
    await poll();
    advance(5_000);
    await poll();
    expect(await storedVisits(ana)).toEqual(["2026-12-15", "2026-12-16"]);
    expect(await attendance.getAttendance(ana, TODAY)).toMatchObject({ totalVisits: 2, visitsThisWeek: 2 });

    // Only the date: the event ids, reasons and sede never reach the database or the logs.
    const tables = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    let dump = "";
    for (const { table_name } of tables) {
      const rows = await db.execute(sql.raw(`select row_to_json(t)::text as j from "${table_name}" t`));
      dump += rows.map((r) => String((r as { j: string }).j)).join("\n");
    }
    expect(dump).not.toMatch(/den_secret_1|att_secret_2|att_secret_3|congelada|Sede Uno/);
    expect(consoleLines.join("\n")).not.toMatch(/att_secret|m-ana/);

    // A visit the welcome recorded never shortens the first import: it still asks for 400 days.
    tnt.visits.set("m-ana", ["2026-11-02", "2026-12-15", "2026-12-16"]);
    expect(await attendance.syncVisits(ana)).toBe("synced");
    expect(tnt.calls.at(-1)).toBe("GET members/m-ana/visits?from=2025-11-11");
    expect(await storedVisits(ana)).toEqual(["2026-11-02", "2026-12-15", "2026-12-16"]);
  });

  it("the coach summary carries attendance counts only (null when not linked)", async () => {
    const solo = await createTestUser("solo@example.com");
    expect((await athlete.getAthleteSummary(solo)).attendance).toBeNull();

    const ana = await createTestUser("ana@example.com");
    await link(ana, "m-ana");
    tnt.visits.set("m-ana", ["2026-12-01", "2026-12-14"]);
    await attendance.syncVisits(ana);
    const summary = await athlete.getAthleteSummary(ana);
    expect(summary.attendance).toEqual({
      visitsThisMonth: 2,
      visitsThisWeek: 1,
      totalVisits: 2,
      weeklyGoal: 3,
      streakWeeks: 0,
      bestStreakWeeks: 0,
      jokerAvailable: true,
    });
    expect(JSON.stringify(summary)).not.toMatch(/2026-12-01|M-ANA|m-ana/);
  });
});
