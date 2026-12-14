/**
 * "Tu sede" and global gym rankings against a real Postgres (runs only with TEST_DATABASE_URL;
 * the database is wiped). TNT itself is never called: visits and membership snapshots are
 * stored rows, and a stub gateway only marks the integration as on (one test stubs the member
 * summary to check that a refresh keeps the branch columns in step).
 *
 * Covers: two branches named by district (never the brand); visit days of the Lima calendar
 * month; the trained-days tie-break and shared ranks; non-friends masked ("Carla R.", no
 * username) and friends shown normally; payloads without ids, emails, member codes or brand
 * names; privacy (activity "nobody", the "Aparecer en rankings de sede y global" opt-out, blocks,
 * revoked links, lapsed memberships); the viewer's own position outside the top 10; viewers
 * without a link, without a branch yet, or with TNT off; the migration backfill; the monthly
 * wins of the last finished month (sede and global need three people; ties all win); and
 * trainers (active trainer_profiles row), who never take part: left out of rows, totals and
 * wins (the next member is #1), a trainer viewer sees the table without a row of their own, and
 * a revoked trainer takes part again.
 */
import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestUser, truncateTables } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TEST_URL = process.env.TEST_DATABASE_URL;
/** Wednesday 2026-12-16 at noon in Lima: the month is December 2026; the last finished month is November. */
const NOW = new Date("2026-12-16T17:00:00Z");

/** Two branches of the same (fictional) brand: shown only by district. */
const SAN_MIGUEL = { id: "gym-sm", name: "Gimnasio Demo Deluxe", address: "Av. Ejemplo 123", district: "San Miguel" };
const LOS_OLIVOS = { id: "gym-lo", name: "Gimnasio Demo Fitness", address: "Calle Prueba 456", district: "Los Olivos" };
type Gym = typeof SAN_MIGUEL;

/** Every key of `value`, recursively (to prove payloads carry no internal ids). */
function allKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, keys));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      allKeys(v, keys);
    }
  }
  return keys;
}

/** The `n` first days of December 2026. */
const decemberDays = (n: number) => Array.from({ length: n }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);

describe.skipIf(!TEST_URL)("sede and global gym rankings (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let friends: typeof import("@/server/social/friends");
  let privacy: typeof import("@/server/social/privacy");
  let gym: typeof import("@/server/together/gymRankings");
  let ranking: typeof import("@/server/together/ranking");
  let gatewayModule: typeof import("@/server/tnt/gateway");
  let benchId = "";

  // ana (the viewer), beto (ana's friend), carla, eva and fede train in San Miguel; dani in Los Olivos.
  // zoe never linked TNT. socio01…socio11 fill San Miguel for the top-10 test.
  const u = { a: "", b: "", c: "", d: "", e: "", f: "", z: "" };
  const fillers: string[] = [];

  const testGateway = (kind: "test" | "disabled", extra: object = {}) => ({ kind, ...extra }) as unknown as import("@/server/tnt/port").TntGateway;

  async function befriend(x: string, xUsername: string, y: string, yUsername: string) {
    await friends.sendFriendRequest(x, yUsername);
    expect(await friends.sendFriendRequest(y, xUsername)).toBe("accepted");
  }

  const snapshot = (memberId: string, homeGym: Gym | null, isCurrent = true) => ({
    member: { id: memberId, code: `C-${memberId}`, displayName: "Socio de prueba", status: isCurrent ? "active" : "expired" },
    homeGym,
    membership: { isCurrent, current: null, scheduled: null },
    freeze: null,
  });

  /** An active TNT link plus the cached snapshot (with its branch columns), as a refresh stores them. */
  async function member(userId: string, homeGym: Gym | null, options: { isCurrent?: boolean } = {}) {
    const memberId = `m-${userId.slice(0, 8)}`;
    await db.insert(schema.tntMemberLinks).values({ userId, tntMemberId: memberId, memberCode: `C-${memberId}`, method: "email" });
    await db.insert(schema.tntMembershipCache).values({
      userId,
      tntMemberId: memberId,
      summary: snapshot(memberId, homeGym, options.isCurrent ?? true) as never,
      fetchedAt: new Date(),
      homeGymId: homeGym?.id ?? null,
      homeGymName: homeGym?.name ?? null,
      homeGymDistrict: homeGym?.district ?? null,
    });
  }

  async function visited(userId: string, ...dates: string[]) {
    await db
      .insert(schema.gymVisits)
      .values(dates.map((visitDate) => ({ userId, visitDate })))
      .onConflictDoNothing();
  }

  /** A workout on `performedOn` with one strength set logged at noon that day (on time). */
  async function trained(userId: string, performedOn: string) {
    const [w] = await db.insert(schema.workouts).values({ userId, performedOn }).returning({ id: schema.workouts.id });
    await db
      .insert(schema.strengthSets)
      .values({ workoutId: w!.id, exerciseId: benchId, setNumber: 1, weightKg: 20, reps: 8, loggedAt: new Date(`${performedOn}T17:00:00Z`) });
  }

  async function okRanking(viewerId: string, scope: "sede" | "global", date?: string) {
    const result = await gym.getGymRanking(viewerId, scope, date);
    if (result.state !== "ok") throw new Error(`expected a ranking, got ${result.state}`);
    return result;
  }

  const brief = (e: { rank: number; count: number; name: string; self: boolean }) => [e.name, e.rank, e.count, e.self];

  /** Gives `userId` an active trainer role (granted by an admin: never re-verified with TNT). */
  const makeTrainer = (userId: string) => db.insert(schema.trainerProfiles).values({ userId, source: "admin" });
  const revokeTrainerRole = (userId: string) =>
    db.update(schema.trainerProfiles).set({ revokedAt: new Date() }).where(eq(schema.trainerProfiles.userId, userId));

  /** `db` that counts the queries started through it (select builders and raw executes). */
  function countingDb() {
    let n = 0;
    const counted = new Set(["select", "selectDistinct", "execute"]);
    const proxy = new Proxy(db, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (typeof value !== "function") return value;
        if (typeof prop === "string" && counted.has(prop)) {
          return (...args: unknown[]) => {
            n += 1;
            return (value as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        return (value as (...a: unknown[]) => unknown).bind(target);
      },
    });
    return { db: proxy, queries: () => n };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    await (await import("@/db/seed")).seed();

    schema = await import("@/db/schema");
    friends = await import("@/server/social/friends");
    privacy = await import("@/server/social/privacy");
    gym = await import("@/server/together/gymRankings");
    ranking = await import("@/server/together/ranking");
    gatewayModule = await import("@/server/tnt/gateway");

    u.a = await createTestUser("ana@example.com", "ana");
    u.b = await createTestUser("beto@example.com", "bparedes");
    u.c = await createTestUser("carla@example.com", "cruiz");
    u.d = await createTestUser("dani@example.com", "dani");
    u.e = await createTestUser("eva@example.com", "eva");
    u.f = await createTestUser("fede@example.com", "fede");
    u.z = await createTestUser("zoe@example.com", "zoe");
    for (let i = 1; i <= 11; i++) {
      const n = String(i).padStart(2, "0");
      fillers.push(await createTestUser(`socio${n}@example.com`, `socio${n}`));
    }
    await db.update(schema.users).set({ name: "Ana Torres" }).where(eq(schema.users.id, u.a));
    await db.update(schema.users).set({ name: "Beto Paredes" }).where(eq(schema.users.id, u.b));
    await db.update(schema.users).set({ name: "Carla Ruiz Paz" }).where(eq(schema.users.id, u.c));
    await db.update(schema.users).set({ name: "Daniel ávila" }).where(eq(schema.users.id, u.d));
    await db.update(schema.users).set({ name: null }).where(eq(schema.users.id, u.e));
    const exercises = await import("@/server/exercises/service");
    const [bench] = await exercises.findExercises(u.a, "press de banca");
    benchId = bench!.id;
  });

  beforeEach(async () => {
    vi.stubEnv("APP_TIMEZONE", "America/Lima");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    gatewayModule.setTntGatewayForTests(testGateway("test"));
    await db.execute(
      sql`truncate table gym_visits, tnt_membership_cache, tnt_member_links, workouts, notifications, friendships, user_blocks, user_privacy, achievements, trainer_profiles cascade`,
    );
    // Users persist between tests: forget which month's wins were already checked.
    await db.update(schema.users).set({ rankingCheckedMonth: null });
    await member(u.a, SAN_MIGUEL);
    await member(u.b, SAN_MIGUEL);
    await member(u.c, SAN_MIGUEL);
    await member(u.e, SAN_MIGUEL);
    await member(u.d, LOS_OLIVOS);
    await befriend(u.a, "ana", u.b, "bparedes");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    gatewayModule?.setTntGatewayForTests(null);
    await closeDb?.();
  });

  // -------------------------------------------------------------------------
  describe("getGymRanking", () => {
    beforeEach(async () => {
      // December (Lima dates); visits of Nov 30 and Jan 1 never count in December.
      await visited(u.a, "2026-11-30", "2026-12-01", "2026-12-15");
      await visited(u.b, "2026-12-02", "2026-12-03", "2026-12-04");
      await visited(u.c, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2027-01-01");
      await visited(u.d, ...decemberDays(9));
      await visited(u.e, "2026-12-10");
    });

    it("Tu sede: the viewer's branch by visit days; friends by name, everyone else masked; named by district", async () => {
      const result = await okRanking(u.a, "sede");
      expect(result.branch).toBe("San Miguel");
      expect(result.month).toEqual({ start: "2026-12-01", end: "2026-12-31", key: "2026-12" });
      expect(result.total).toBe(4);
      expect(result.top).toEqual([
        { rank: 1, count: 4, self: false, friend: false, name: "Carla R.", username: null, image: null, district: null },
        { rank: 2, count: 3, self: false, friend: true, name: "Beto Paredes", username: "bparedes", image: null, district: null },
        { rank: 3, count: 2, self: true, friend: false, name: "Ana Torres", username: "ana", image: null, district: null },
        // eva has no name: a generic one, never her username.
        { rank: 4, count: 1, self: false, friend: false, name: "Socio", username: null, image: null, district: null },
      ]);
      expect(result.viewer).toEqual(result.top[2]);

      const keys = allKeys(result);
      expect([...keys].sort()).toEqual(
        ["branch", "count", "district", "end", "friend", "image", "key", "month", "name", "rank", "scope", "self", "start", "state", "top", "total", "username", "viewer"].sort(),
      );
      const json = JSON.stringify(result);
      for (const id of [...Object.values(u), ...fillers]) expect(json).not.toContain(id);
      for (const secret of ["@example.com", "C-m-", "carla", "cruiz", "eva", "Deluxe", "Fitness", "gym-sm"]) expect(json).not.toContain(secret);
    });

    it("Global: every branch, each row with its district", async () => {
      const result = await okRanking(u.a, "global");
      expect(result.branch).toBeNull();
      expect(result.total).toBe(5);
      expect(result.top.map((e) => [e.name, e.rank, e.count, e.district])).toEqual([
        ["Daniel Á.", 1, 9, "Los Olivos"],
        ["Carla R.", 2, 4, "San Miguel"],
        ["Beto Paredes", 3, 3, "San Miguel"],
        ["Ana Torres", 4, 2, "San Miguel"],
        ["Socio", 5, 1, "San Miguel"],
      ]);
      expect(result.viewer).toMatchObject({ rank: 4, self: true });
      // dani, in the other branch, sees his own branch alone.
      const losOlivos = await okRanking(u.d, "sede");
      expect(losOlivos.branch).toBe("Los Olivos");
      expect(losOlivos.top.map(brief)).toEqual([["Daniel ávila", 1, 9, true]]);
      expect(JSON.stringify(await okRanking(u.d, "global"))).not.toContain("Deluxe");
    });

    it("Tu sede is the district: another branch in the same district (any brand) shares the table", async () => {
      // Same district, other TNT branch id and brand, district spelled with other casing.
      await member(u.f, { id: "gym-sm-2", name: "Otra Marca Demo", address: "Jr. Prueba 789", district: "san miguel" });
      await visited(u.f, ...decemberDays(6));
      const result = await okRanking(u.a, "sede");
      expect(result.branch).toBe("San Miguel");
      // fede's stored name is his email local part (createTestUser): never shown, not even masked.
      expect(result.top.map((e) => e.name)).toEqual(["Socio", "Carla R.", "Beto Paredes", "Ana Torres", "Socio"]);
      expect(JSON.stringify(result)).not.toContain("Otra Marca");
      // One label per district, whatever casing each branch stored: fede's sede and his row in the
      // global ranking say "San Miguel" too.
      expect((await okRanking(u.f, "sede")).branch).toBe("San Miguel");
      expect(new Set((await okRanking(u.a, "global")).top.map((e) => e.district))).toEqual(new Set(["San Miguel", "Los Olivos"]));
      // Los Olivos stays apart.
      expect((await okRanking(u.d, "sede")).top.map(brief)).toEqual([["Daniel ávila", 1, 9, true]]);
    });

    it("trained days break ties in visit days; equal on both → shared rank", async () => {
      await visited(u.a, "2026-12-16");
      await trained(u.b, "2026-12-05");
      // ana 3 visits, 0 trained days; beto 3 visits, 1 trained day.
      expect((await okRanking(u.a, "sede")).top.map(brief)).toEqual([
        ["Carla R.", 1, 4, false],
        ["Beto Paredes", 2, 3, false],
        ["Ana Torres", 3, 3, true],
        ["Socio", 4, 1, false],
      ]);
      await trained(u.a, "2026-12-06");
      expect((await okRanking(u.a, "sede")).top.map(brief)).toEqual([
        ["Carla R.", 1, 4, false],
        ["Ana Torres", 2, 3, true],
        ["Beto Paredes", 2, 3, false],
        ["Socio", 4, 1, false],
      ]);
    });

    it("privacy: activity 'nobody', the opt-out, blocks, revoked links and lapsed memberships exclude a member", async () => {
      await member(u.f, SAN_MIGUEL);
      await visited(u.f, ...decemberDays(6));
      expect((await okRanking(u.a, "sede")).top.map((e) => e.name)).toEqual(["Socio", "Carla R.", "Beto Paredes", "Ana Torres", "Socio"]);

      await privacy.updatePrivacySettings(u.f, { activityVisibility: "nobody" });
      await privacy.updatePrivacySettings(u.e, { showInGymRankings: false });
      expect((await okRanking(u.a, "sede")).top.map((e) => e.name)).toEqual(["Carla R.", "Beto Paredes", "Ana Torres"]);
      expect((await okRanking(u.a, "global")).top.map((e) => e.name)).toEqual(["Daniel Á.", "Carla R.", "Beto Paredes", "Ana Torres"]);

      await friends.blockUser(u.c, "ana");
      expect((await okRanking(u.a, "sede")).top.map((e) => e.name)).toEqual(["Beto Paredes", "Ana Torres"]);
      // The block hides ana from carla too.
      expect((await okRanking(u.c, "sede")).top.map((e) => e.name)).toEqual(["Carla Ruiz Paz", "Beto P."]);

      await db.update(schema.tntMemberLinks).set({ revokedAt: new Date() }).where(eq(schema.tntMemberLinks.userId, u.b));
      await db
        .update(schema.tntMembershipCache)
        .set({ summary: snapshot("m-lapsed", LOS_OLIVOS, false) as never })
        .where(eq(schema.tntMembershipCache.userId, u.d));
      expect((await okRanking(u.a, "global")).top.map((e) => e.name)).toEqual(["Ana Torres"]);
    });

    it("a name that is really the email local part (any case) or a handle is never shown masked", async () => {
      await member(u.f, SAN_MIGUEL);
      await visited(u.f, ...decemberDays(6));
      const fedeShown = async () => (await okRanking(u.a, "sede")).top[0]!.name;
      // createTestUser saved "fede" (the local part of fede@example.com) as the name.
      expect(await fedeShown()).toBe("Socio");
      await db.update(schema.users).set({ name: " FEDE " }).where(eq(schema.users.id, u.f));
      expect(await fedeShown()).toBe("Socio");
      await db.update(schema.users).set({ name: "fede.gomez92" }).where(eq(schema.users.id, u.f));
      expect(await fedeShown()).toBe("Socio");
      await db.update(schema.users).set({ name: "Federico Gómez" }).where(eq(schema.users.id, u.f));
      expect(await fedeShown()).toBe("Federico G.");
      // A first name equal to the username would hand out the handle: masked as one too.
      await db.update(schema.users).set({ name: "Fede Ruiz" }).where(eq(schema.users.id, u.f));
      expect(await fedeShown()).toBe("Socio");
      // A friend sees the stored name as everywhere else in the app.
      await db.update(schema.users).set({ name: "fede" }).where(eq(schema.users.id, u.f));
      await befriend(u.a, "ana", u.f, "fede");
      expect((await okRanking(u.a, "sede")).top[0]).toMatchObject({ name: "fede", friend: true });
    });

    it("a viewer whose membership lapsed is told why they are missing", async () => {
      await db
        .update(schema.tntMembershipCache)
        .set({ summary: snapshot("m-lapsed", SAN_MIGUEL, false) as never })
        .where(eq(schema.tntMembershipCache.userId, u.a));
      const access = await gym.getGymRankingAccess(u.a);
      expect(access).toEqual({ tnt: "linked", branch: { id: "gym-sm", district: "San Miguel", label: "San Miguel" }, listed: false, membershipCurrent: false, trainer: false });
      const result = await gym.getGymRanking(u.a, "sede", undefined, undefined, access);
      if (result.state !== "ok") throw new Error(result.state);
      expect(result.viewer).toBeNull();
      expect(result.top.map((e) => e.name)).toEqual(["Carla R.", "Beto Paredes", "Socio"]);
      expect(await gym.gymRankingPlace(u.a, "global", result.month)).toBeNull();
    });

    it("an opted-out viewer still sees the table, without themselves", async () => {
      await privacy.updatePrivacySettings(u.a, { showInGymRankings: false });
      expect(await gym.getGymRankingAccess(u.a)).toEqual({ tnt: "linked", branch: { id: "gym-sm", district: "San Miguel", label: "San Miguel" }, listed: false, membershipCurrent: true, trainer: false });
      const result = await okRanking(u.a, "sede");
      expect(result.viewer).toBeNull();
      expect(result.total).toBe(3);
      expect(result.top.map((e) => e.name)).toEqual(["Carla R.", "Beto Paredes", "Socio"]);
      expect(await gym.gymRankingPlace(u.a, "sede", result.month)).toBeNull();
    });

    it("trainers never take part: left out of the rows and the totals, so the next member is #1", async () => {
      // dani (9 visits) leads the global ranking and carla (4) the sede; both are trainers.
      await makeTrainer(u.d);
      await makeTrainer(u.c);
      const global = await okRanking(u.a, "global");
      expect(global.total).toBe(3);
      expect(global.top.map((e) => [e.name, e.rank, e.count])).toEqual([
        ["Beto Paredes", 1, 3],
        ["Ana Torres", 2, 2],
        ["Socio", 3, 1],
      ]);
      expect(global.viewer).toMatchObject({ rank: 2, self: true });
      const sede = await okRanking(u.a, "sede");
      expect(sede.total).toBe(3);
      expect(sede.top.map(brief)).toEqual([
        ["Beto Paredes", 1, 3, false],
        ["Ana Torres", 2, 2, true],
        ["Socio", 3, 1, false],
      ]);
      expect(await gym.gymRankingPlace(u.a, "global", sede.month)).toEqual({ rank: 2, score: 2, participants: 3, branch: null });

      // A revoked trainer takes part again.
      await revokeTrainerRole(u.d);
      const back = await okRanking(u.a, "global");
      expect(back.total).toBe(4);
      expect(back.top[0]).toMatchObject({ name: "Daniel Á.", rank: 1, count: 9 });
    });

    it("a trainer viewer sees the table without a row of their own", async () => {
      await makeTrainer(u.a);
      const access = await gym.getGymRankingAccess(u.a);
      expect(access).toEqual({ tnt: "linked", branch: { id: "gym-sm", district: "San Miguel", label: "San Miguel" }, listed: false, membershipCurrent: true, trainer: true });
      const result = await gym.getGymRanking(u.a, "sede", undefined, undefined, access);
      if (result.state !== "ok") throw new Error(result.state);
      expect(result.viewer).toBeNull();
      expect(result.total).toBe(3);
      expect(result.top.map((e) => e.name)).toEqual(["Carla R.", "Beto Paredes", "Socio"]);
      expect((await okRanking(u.a, "global")).top.some((e) => e.self)).toBe(false);
      expect(await gym.gymRankingPlace(u.a, "global", result.month)).toBeNull();

      await revokeTrainerRole(u.a);
      expect(await gym.getGymRankingAccess(u.a)).toMatchObject({ listed: true, trainer: false });
      expect((await okRanking(u.a, "sede")).viewer).toMatchObject({ rank: 3, self: true });
    });

    it("trainers do not change the number of queries", async () => {
      const none = countingDb();
      await gym.getGymRanking(u.a, "global", undefined, none.db);
      await makeTrainer(u.d);
      await makeTrainer(u.a);
      const some = countingDb();
      const result = await gym.getGymRanking(u.a, "global", undefined, some.db);
      if (result.state !== "ok") throw new Error(result.state);
      expect(result.total).toBe(3);
      expect(some.queries()).toBe(none.queries());
    });

    it("the viewer outside the top 10: ten rows (ties shared) plus their own row and position", async () => {
      // San Miguel: 11 more members with 10, 10, 9, 8, 7, 6, 6, 5, 5, 4, 4 visit days.
      const small = countingDb();
      await gym.getGymRanking(u.a, "sede", undefined, small.db);
      const counts = [10, 10, 9, 8, 7, 6, 6, 5, 5, 4, 4];
      for (const [i, id] of fillers.entries()) {
        await member(id, SAN_MIGUEL);
        await visited(id, ...decemberDays(counts[i]!));
      }

      const big = countingDb();
      const result = await gym.getGymRanking(u.a, "sede", undefined, big.db);
      if (result.state !== "ok") throw new Error(result.state);
      // 11 fillers + ana, beto, carla, eva.
      expect(result.total).toBe(15);
      expect(result.top.map((e) => e.rank)).toEqual([1, 1, 3, 4, 5, 6, 6, 8, 8, 10]);
      expect(result.top.every((e) => !e.self && e.username === null)).toBe(true);
      // carla 4 ties the two members at rank 10 (and is the tenth row: ties follow the username);
      // beto 3 → 13; ana 2 → 14; eva 1 → 15.
      expect(result.viewer).toMatchObject({ rank: 14, count: 2, self: true, name: "Ana Torres" });
      // The same few queries whatever the number of members (aggregated in SQL, top N with LIMIT).
      expect(big.queries()).toBe(small.queries());
    });
  });

  // -------------------------------------------------------------------------
  describe("who can see them", () => {
    it("a viewer without a TNT link, with TNT off, or without a branch yet", async () => {
      expect(await gym.getGymRankingAccess(u.z)).toEqual({ tnt: "unlinked" });
      expect(await gym.getGymRanking(u.z, "sede")).toEqual({ scope: "sede", state: "unlinked" });
      expect(await gym.getGymRanking(u.z, "global")).toEqual({ scope: "global", state: "unlinked" });

      // Linked, but TNT has not told the branch yet: no sede, the global ranking works.
      await member(u.z, null);
      await visited(u.z, "2026-12-01");
      expect(await gym.getGymRankingAccess(u.z)).toEqual({ tnt: "linked", branch: null, listed: true, membershipCurrent: true, trainer: false });
      expect(await gym.getGymRanking(u.z, "sede")).toEqual({ scope: "sede", state: "no_branch" });
      expect((await okRanking(u.z, "global")).viewer).toMatchObject({ self: true, count: 1, district: null });

      gatewayModule.setTntGatewayForTests(testGateway("disabled"));
      expect(await gym.getGymRankingAccess(u.a)).toEqual({ tnt: "disabled" });
      expect(await gym.getGymRanking(u.a, "global")).toEqual({ scope: "global", state: "disabled" });
    });
  });

  // -------------------------------------------------------------------------
  describe("home branch columns", () => {
    it("a membership refresh keeps them in step with TNT's snapshot (district blank → NULL)", async () => {
      const membership = await import("@/server/tnt/membership");
      const [link] = await db.select().from(schema.tntMemberLinks).where(eq(schema.tntMemberLinks.userId, u.a));
      const summary = (homeGym: Gym | null) => ({
        ...snapshot(link!.tntMemberId, homeGym),
        membership: { isCurrent: true, blockReason: "none", current: null, scheduled: null },
        access: { qrPayload: "qr-de-prueba", qrFormat: "text" },
      });
      let next = summary({ ...LOS_OLIVOS, district: "  " });
      gatewayModule.setTntGatewayForTests(testGateway("test", { getMemberSummary: async () => next }));
      const columns = async () =>
        (
          await db
            .select({
              id: schema.tntMembershipCache.homeGymId,
              name: schema.tntMembershipCache.homeGymName,
              district: schema.tntMembershipCache.homeGymDistrict,
            })
            .from(schema.tntMembershipCache)
            .where(eq(schema.tntMembershipCache.userId, u.a))
        )[0];

      expect((await membership.refreshMembership(u.a)).state).toBe("ok");
      expect(await columns()).toEqual({ id: "gym-lo", name: "Gimnasio Demo Fitness", district: null });
      expect(await gym.getGymRankingAccess(u.a)).toMatchObject({ branch: { id: "gym-lo", label: "Gimnasio Demo Fitness" } });

      next = summary(null);
      await membership.refreshMembership(u.a, new Date(NOW.getTime() + 1000));
      expect(await columns()).toEqual({ id: null, name: null, district: null });
    });

    it("the migration backfills them from the cached snapshot JSON, only where missing (idempotent)", async () => {
      await db
        .update(schema.tntMembershipCache)
        .set({ homeGymId: null, homeGymName: null, homeGymDistrict: null })
        .where(and(eq(schema.tntMembershipCache.userId, u.b)));
      await db
        .update(schema.tntMembershipCache)
        .set({ homeGymName: "Kept as stored" })
        .where(eq(schema.tntMembershipCache.userId, u.c));
      const statements = readFileSync("./drizzle/0029_gym_rankings.sql", "utf8").split("--> statement-breakpoint");
      const backfill = statements.at(-1)!;
      expect(backfill).toContain("UPDATE");
      await db.execute(sql.raw(backfill));
      await db.execute(sql.raw(backfill));

      const rows = await db
        .select({
          userId: schema.tntMembershipCache.userId,
          id: schema.tntMembershipCache.homeGymId,
          name: schema.tntMembershipCache.homeGymName,
          district: schema.tntMembershipCache.homeGymDistrict,
        })
        .from(schema.tntMembershipCache);
      const byUser = new Map(rows.map((r) => [r.userId, r]));
      expect(byUser.get(u.b)).toMatchObject({ id: "gym-sm", name: "Gimnasio Demo Deluxe", district: "San Miguel" });
      // Rows that already have a branch are left alone.
      expect(byUser.get(u.c)).toMatchObject({ id: "gym-sm", name: "Kept as stored" });
    });
  });

  // -------------------------------------------------------------------------
  describe("monthly wins (last finished month)", () => {
    const codes = (unlocked: { code: string }[]) => unlocked.map((a) => a.code).sort();

    it("ties at #1 all win; sede and global need three people; awarded once", async () => {
      // November: ana and carla 5 visits each (San Miguel), beto 2, dani 3 (Los Olivos, alone in his branch).
      const nov = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;
      await visited(u.a, nov(2), nov(4), nov(6), nov(8), nov(30));
      await visited(u.c, nov(1), nov(3), nov(5), nov(7), nov(9));
      await visited(u.b, nov(10), nov(11));
      await visited(u.d, nov(12), nov(13), nov(14));
      // December visits do not count for November.
      await visited(u.b, ...decemberDays(9));

      const unlocked = await ranking.claimLastMonthRankingWins(u.a);
      expect(codes(unlocked)).toEqual(["ranking_month_branch_1:2026-11", "ranking_month_friends_1:2026-11", "ranking_month_global_1:2026-11"]);
      expect(unlocked.find((a) => a.code.startsWith("ranking_month_branch_1:"))).toMatchObject({ title: "Puesto 1 en San Miguel · Noviembre 2026", xp: 75 });
      expect(unlocked.find((a) => a.code.startsWith("ranking_month_global_1:"))).toMatchObject({ title: "Puesto 1 de todas las sedes · Noviembre 2026", xp: 100 });
      expect(await ranking.claimLastMonthRankingWins(u.a)).toEqual([]);

      // carla ties ana at #1 (she has no friends: no friends win).
      expect(codes(await ranking.claimLastMonthRankingWins(u.c))).toEqual(["ranking_month_branch_1:2026-11", "ranking_month_global_1:2026-11"]);
      // dani is alone in Los Olivos (fewer than three) and third globally.
      expect(await ranking.claimLastMonthRankingWins(u.d)).toEqual([]);
      // beto is behind in all three.
      expect(await ranking.claimLastMonthRankingWins(u.b)).toEqual([]);

      const gamification = await import("@/server/gamification/service");
      const log = await gamification.getAchievementLog(u.a, { category: "together" });
      expect(log.months.flatMap((m) => m.items.map((i) => i.code)).sort()).toEqual(codes(unlocked));
    });

    it("trainers never win: the best member who is not a trainer is #1 in the sede and global", async () => {
      // November: carla (San Miguel) 7 visits and dani (Los Olivos) 6, both trainers; ana 5, beto 2.
      const nov = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;
      await visited(u.c, nov(1), nov(2), nov(3), nov(4), nov(5), nov(6), nov(7));
      await visited(u.d, nov(10), nov(11), nov(12), nov(13), nov(14), nov(15));
      await visited(u.a, nov(2), nov(4), nov(6), nov(8), nov(30));
      await visited(u.b, nov(10), nov(11));
      await makeTrainer(u.c);
      await makeTrainer(u.d);

      expect(await ranking.claimLastMonthRankingWins(u.c)).toEqual([]);
      expect(await ranking.claimLastMonthRankingWins(u.d)).toEqual([]);
      // San Miguel without carla is still three people (ana, beto, eva).
      expect(codes(await ranking.claimLastMonthRankingWins(u.a))).toEqual([
        "ranking_month_branch_1:2026-11",
        "ranking_month_friends_1:2026-11",
        "ranking_month_global_1:2026-11",
      ]);
      expect(await ranking.claimLastMonthRankingWins(u.b)).toEqual([]);
    });

    it("no sede or global win for an opted-out viewer, a branch below three people, or without a link", async () => {
      await visited(u.e, "2026-11-02", "2026-11-03");
      await privacy.updatePrivacySettings(u.e, { showInGymRankings: false });
      expect(await ranking.claimLastMonthRankingWins(u.e)).toEqual([]);

      // Two people left in San Miguel (ana and carla): not enough for the sede; global has dani too.
      // (beto, now without a link, still counts in ana's friends ranking by trained days.)
      await db.update(schema.tntMemberLinks).set({ revokedAt: new Date() }).where(eq(schema.tntMemberLinks.userId, u.b));
      await visited(u.a, "2026-11-05");
      expect(codes(await ranking.claimLastMonthRankingWins(u.a))).toEqual(["ranking_month_friends_1:2026-11", "ranking_month_global_1:2026-11"]);

      expect(await ranking.claimLastMonthRankingWins(u.z)).toEqual([]);
    });
  });
});
