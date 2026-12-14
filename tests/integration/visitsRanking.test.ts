/**
 * Friends ranking by gym visits against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped). TNT itself is never called: visits are stored rows, and a stub gateway
 * only marks the integration as on (the ranking reads stored data only).
 *
 * Covers: visit days in the current ISO week / calendar month (Lima dates); friends without a
 * TNT link (or with a revoked one, or with TNT off) scored by trained days; the trained-days
 * tie-break; the privacy rule (activity "nobody" and strangers excluded); payloads without
 * internal ids; the batched queries (same count for 2 or 4 friends); and the lazy
 * "Puesto 1 de la semana" achievement (ties, at least two people, a score of at least 1,
 * idempotent, ISO week 53).
 */
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestUser, onDate, truncateTables } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TEST_URL = process.env.TEST_DATABASE_URL;
/** Wednesday 2026-12-16 at noon in Lima: ISO week 2026-W51 (Dec 14 → 20); last week is W50. */
const NOW = new Date("2026-12-16T17:00:00Z");
const TODAY = "2026-12-16";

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

describe.skipIf(!TEST_URL)("friends ranking by gym visits (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let friends: typeof import("@/server/social/friends");
  let privacy: typeof import("@/server/social/privacy");
  let ranking: typeof import("@/server/together/ranking");
  let gatewayModule: typeof import("@/server/tnt/gateway");
  let benchId = "";

  // ana (the viewer), beto and dani are linked to TNT; carla is not; eva is a linked stranger.
  const u = { a: "", b: "", c: "", d: "", e: "" };

  const testGateway = (kind: "test" | "disabled") => ({ kind }) as unknown as import("@/server/tnt/port").TntGateway;

  async function befriend(x: string, xUsername: string, y: string, yUsername: string) {
    await friends.sendFriendRequest(x, yUsername);
    expect(await friends.sendFriendRequest(y, xUsername)).toBe("accepted");
  }

  const link = (userId: string, tntMemberId: string) =>
    db.insert(schema.tntMemberLinks).values({ userId, tntMemberId, memberCode: tntMemberId.toUpperCase(), method: "email" });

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

  const row = (username: string, self: boolean, count: number, rank: number, metric: "visits" | "workouts" = "visits") => ({
    person: expect.objectContaining({ username }),
    self,
    rank,
    count,
    metric,
  });

  const rankingCodes = async (userId: string) =>
    (
      await db
        .select({ code: schema.achievements.code, title: schema.achievements.title, xp: schema.achievements.xp })
        .from(schema.achievements)
        .where(and(eq(schema.achievements.userId, userId), sql`left(${schema.achievements.code}, 15) = 'ranking_week_1:'`))
    ).sort((x, y) => (x.code < y.code ? -1 : 1));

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
    ranking = await import("@/server/together/ranking");
    gatewayModule = await import("@/server/tnt/gateway");

    u.a = await createTestUser("ana@example.com", "ana");
    u.b = await createTestUser("beto@example.com", "beto");
    u.c = await createTestUser("carla@example.com", "carla");
    u.d = await createTestUser("dani@example.com", "dani");
    u.e = await createTestUser("eva@example.com", "eva");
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
      sql`truncate table gym_visits, tnt_member_links, workouts, notifications, friendships, user_blocks, user_privacy, achievements cascade`,
    );
    await link(u.a, "m-ana");
    await link(u.b, "m-beto");
    await link(u.d, "m-dani");
    await link(u.e, "m-eva");
    await befriend(u.a, "ana", u.b, "beto");
    await befriend(u.a, "ana", u.c, "carla");
    await befriend(u.a, "ana", u.d, "dani");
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
  describe("getFriendsRanking", () => {
    beforeEach(async () => {
      // This week (Dec 14 → 16 so far). ana also went last Sunday (Dec 13: last week).
      await visited(u.a, "2026-12-13", "2026-12-14", "2026-12-15");
      await visited(u.b, "2026-12-14", "2026-12-15", "2026-12-16");
      await trained(u.a, "2026-12-14");
      // carla has no TNT link: her trained days score.
      await trained(u.c, "2026-12-14");
      await trained(u.c, "2026-12-15");
      await trained(u.c, "2026-12-15");
      // dani hides his activity; eva is not a friend.
      await visited(u.d, "2026-12-14", "2026-12-15", "2026-12-16");
      await visited(u.e, "2026-12-14", "2026-12-15", "2026-12-16");
      await privacy.updatePrivacySettings(u.d, { activityVisibility: "nobody" });
    });

    it("this week by visit days; no TNT link → trained days; equal scores split by trained days", async () => {
      const result = await ranking.getFriendsRanking(u.a);
      // ana and carla both score 2; carla trained 2 days, ana 1 → carla ahead.
      expect(result).toEqual({
        period: "semana",
        start: "2026-12-14",
        end: "2026-12-20",
        entries: [row("beto", false, 3, 1), row("carla", false, 2, 2, "workouts"), row("ana", true, 2, 3)],
      });

      const keys = allKeys(result);
      expect([...keys].sort()).toEqual(["count", "end", "entries", "image", "metric", "name", "period", "person", "rank", "self", "start", "username"]);
      for (const id of Object.values(u)) expect(JSON.stringify(result)).not.toContain(id);
    });

    it("the month counts every visit day of the calendar month (Lima dates)", async () => {
      const result = await ranking.getFriendsRanking(u.a, "mes");
      expect(result.start).toBe("2026-12-01");
      expect(result.end).toBe("2026-12-31");
      // ana 3 visits (Dec 13, 14, 15) and 1 trained day; beto 3 visits, 0 trained days.
      expect(result.entries).toEqual([row("ana", true, 3, 1), row("beto", false, 3, 2), row("carla", false, 2, 3, "workouts")]);
    });

    it("equal on both scores → same rank", async () => {
      await trained(u.b, "2026-12-16");
      await visited(u.a, "2026-12-16");
      // ana 3 visits + 1 trained day; beto 3 visits + 1 trained day.
      expect((await ranking.getFriendsRanking(u.a)).entries).toEqual([row("ana", true, 3, 1), row("beto", false, 3, 1), row("carla", false, 2, 3, "workouts")]);
    });

    it("privacy: activity 'nobody' and not sharing workouts or routine exclude a friend", async () => {
      await privacy.updatePrivacySettings(u.d, { activityVisibility: "friends" });
      // dani ties beto on visits; usernames only order rows inside the tie.
      expect((await ranking.getFriendsRanking(u.a)).entries.map((e) => [e.person.username, e.rank])).toEqual([
        ["beto", 1],
        ["dani", 1],
        ["carla", 3],
        ["ana", 4],
      ]);

      await privacy.updatePrivacySettings(u.b, { shareWorkouts: false });
      await privacy.updatePrivacySettings(u.d, { shareRoutine: false });
      expect((await ranking.getFriendsRanking(u.a)).entries.map((e) => e.person.username)).toEqual(["carla", "ana"]);

      await privacy.updatePrivacySettings(u.c, { activityVisibility: "nobody" });
      // Only the viewer is left: no ranking (the UI invites friends).
      expect((await ranking.getFriendsRanking(u.a)).entries).toEqual([]);
    });

    it("a revoked TNT link, or TNT off, scores trained days instead", async () => {
      await db.update(schema.tntMemberLinks).set({ revokedAt: new Date() }).where(eq(schema.tntMemberLinks.userId, u.b));
      expect((await ranking.getFriendsRanking(u.a)).entries).toEqual([
        row("carla", false, 2, 1, "workouts"),
        row("ana", true, 2, 2),
        row("beto", false, 0, 3, "workouts"),
      ]);

      gatewayModule.setTntGatewayForTests(testGateway("disabled"));
      expect((await ranking.getFriendsRanking(u.a)).entries).toEqual([
        row("carla", false, 2, 1, "workouts"),
        row("ana", true, 1, 2, "workouts"),
        row("beto", false, 0, 3, "workouts"),
      ]);
    });

    it("batched: the same number of queries for two friends as for four", async () => {
      await privacy.updatePrivacySettings(u.d, { activityVisibility: "friends" });
      const before = countingDb();
      const small = await ranking.getFriendsRanking(u.e, "semana", TODAY, before.db);
      expect(small.entries).toEqual([]);

      // eva with two sharing friends, then with four.
      await befriend(u.e, "eva", u.a, "ana");
      await befriend(u.e, "eva", u.b, "beto");
      const two = countingDb();
      expect((await ranking.getFriendsRanking(u.e, "semana", TODAY, two.db)).entries).toHaveLength(3);
      await befriend(u.e, "eva", u.c, "carla");
      await befriend(u.e, "eva", u.d, "dani");
      const four = countingDb();
      expect((await ranking.getFriendsRanking(u.e, "semana", TODAY, four.db)).entries).toHaveLength(5);
      expect(four.queries()).toBe(two.queries());
      expect(two.queries()).toBeGreaterThan(0);
    });
  });

  // -------------------------------------------------------------------------
  describe("claimLastWeekRankingWin", () => {
    it("awards everyone tied at #1 of last week, once, as a 'together' achievement", async () => {
      // Last week (2026-W50, Dec 7 → 13): ana and beto 2 visits each, carla 1 trained day.
      await visited(u.a, "2026-12-08", "2026-12-10");
      await visited(u.b, "2026-12-09", "2026-12-11");
      await trained(u.c, "2026-12-09");
      // dani hides his activity: his 5 visits never beat ana in her ranking.
      await visited(u.d, "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11");
      await privacy.updatePrivacySettings(u.d, { activityVisibility: "nobody" });
      // Visits of this week do not count for last week.
      await visited(u.b, "2026-12-14", "2026-12-15");

      const unlocked = await ranking.claimLastWeekRankingWin(u.a);
      expect(unlocked).toEqual([{ code: "ranking_week_1:2026-W50", title: "Puesto 1 · semana 50", description: expect.any(String), xp: 50 }]);
      expect(await ranking.claimLastWeekRankingWin(u.a)).toEqual([]);
      expect(await rankingCodes(u.a)).toEqual([{ code: "ranking_week_1:2026-W50", title: "Puesto 1 · semana 50", xp: 50 }]);

      // The tie: beto earns it too when he opens his ranking; carla (1 trained day vs ana's 2 visits) does not.
      expect(await ranking.claimLastWeekRankingWin(u.b)).toHaveLength(1);
      expect(await ranking.claimLastWeekRankingWin(u.c)).toEqual([]);

      const { achievementCategory } = await import("@/domain/achievementLog");
      expect(achievementCategory("ranking_week_1:2026-W50")).toBe("together");
      const gamification = await import("@/server/gamification/service");
      const log = await gamification.getAchievementLog(u.a, { category: "together" });
      expect(log.months.flatMap((m) => m.items.map((i) => i.code))).toEqual(["ranking_week_1:2026-W50"]);
    });

    it("no award below #1, at zero, or with fewer than two people", async () => {
      await visited(u.b, "2026-12-08");
      expect(await ranking.claimLastWeekRankingWin(u.a)).toEqual([]);

      // Everyone at zero in week 49: a tie at #1 with nothing done earns nothing.
      expect(await ranking.claimLastWeekRankingWin(u.a, "2026-12-09")).toEqual([]);

      // eva went every day but has no friends: nobody to beat.
      await visited(u.e, "2026-12-07", "2026-12-08", "2026-12-09");
      expect(await ranking.claimLastWeekRankingWin(u.e)).toEqual([]);

      // carla's ranking is carla and ana, both at zero (beto is not her friend): nothing.
      expect(await ranking.claimLastWeekRankingWin(u.c)).toEqual([]);
      expect(await rankingCodes(u.a)).toEqual([]);
    });

    it("the current week never counts until it is finished; ISO week 53 crosses the new year", async () => {
      await visited(u.a, "2026-12-29", "2027-01-02");
      await visited(u.b, "2026-12-30");
      // Still inside week 53: it is not finished yet.
      expect(await ranking.claimLastWeekRankingWin(u.a, "2027-01-03")).toEqual([]);
      // The Monday after: week 53 is the last finished week.
      const unlocked = await ranking.claimLastWeekRankingWin(u.a, "2027-01-04");
      expect(unlocked.map((a) => [a.code, a.title])).toEqual([["ranking_week_1:2026-W53", "Puesto 1 · semana 53"]]);
      expect(await ranking.claimLastWeekRankingWin(u.b, "2027-01-04")).toEqual([]);

      // On New Year's Day the app clock's current week is still week 53 (Dec 28 → Jan 3).
      const w53 = await onDate("2027-01-01", () => ranking.getFriendsRanking(u.a));
      expect(w53).toEqual({
        period: "semana",
        start: "2026-12-28",
        end: "2027-01-03",
        entries: [row("ana", true, 2, 1), row("beto", false, 1, 2), row("carla", false, 0, 3, "workouts"), row("dani", false, 0, 3)],
      });
    });
  });
});
