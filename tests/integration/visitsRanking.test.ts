/**
 * Friends ranking by gym visits against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped). TNT itself is never called: visits are stored rows, and a stub gateway
 * only marks the integration as on (the ranking reads stored data only).
 *
 * Covers: visit days in the current calendar month (Lima dates); friends without a TNT link
 * (or with a revoked one, or with TNT off) scored by trained days; the trained-days tie-break;
 * the privacy rule (activity "nobody" and strangers excluded); payloads without internal ids;
 * the batched queries (same count for 2 or 4 friends); the lazy monthly "Puesto 1 entre amigos"
 * achievement (ties, at least two people, a score of at least 1, idempotent, December →
 * January); that stored weekly wins of the earlier ranking still render; and that trainers
 * (active trainer_profiles row) never take part: not as friends, not as the viewer (who still
 * sees the ranking with a note), never as winners, while a revoked trainer takes part again.
 */
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestUser, onDate, truncateTables } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TEST_URL = process.env.TEST_DATABASE_URL;
/** Wednesday 2026-12-16 at noon in Lima: the month is December 2026; the last finished month is November. */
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

  /** Gives `userId` an active trainer role (granted by an admin: never re-verified with TNT). */
  const makeTrainer = (userId: string) => db.insert(schema.trainerProfiles).values({ userId, source: "admin" });
  const revokeTrainerRole = (userId: string) =>
    db.update(schema.trainerProfiles).set({ revokedAt: new Date() }).where(eq(schema.trainerProfiles.userId, userId));

  const FRIENDS_WIN = "ranking_month_friends_1:";
  const rankingCodes = async (userId: string) =>
    (
      await db
        .select({ code: schema.achievements.code, title: schema.achievements.title, xp: schema.achievements.xp })
        .from(schema.achievements)
        .where(and(eq(schema.achievements.userId, userId), sql`starts_with(${schema.achievements.code}, ${FRIENDS_WIN})`))
    ).sort((x, y) => (x.code < y.code ? -1 : 1));
  /** The friends wins among what a claim unlocked (sede and global are covered in branchRankings.test.ts). */
  const friendsWins = <T extends { code: string }>(unlocked: T[]) => unlocked.filter((a) => a.code.startsWith(FRIENDS_WIN));
  const DECEMBER = { start: "2026-12-01", end: "2026-12-31", key: "2026-12" };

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
      sql`truncate table gym_visits, tnt_member_links, workouts, notifications, friendships, user_blocks, user_privacy, achievements, trainer_profiles cascade`,
    );
    // Users persist between tests: forget which month's wins were already checked.
    await db.update(schema.users).set({ rankingCheckedMonth: null });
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
      // December so far (Dec 13 → 16), plus visits of November that never count in December.
      await visited(u.a, "2026-11-30", "2026-12-13", "2026-12-14", "2026-12-15");
      await visited(u.b, "2026-12-14", "2026-12-15", "2026-12-16");
      await trained(u.a, "2026-12-14");
      // carla has no TNT link: her trained days score.
      await trained(u.c, "2026-11-30");
      await trained(u.c, "2026-12-14");
      await trained(u.c, "2026-12-15");
      await trained(u.c, "2026-12-15");
      // dani hides his activity; eva is not a friend.
      await visited(u.d, "2026-12-14", "2026-12-15", "2026-12-16");
      await visited(u.e, "2026-12-14", "2026-12-15", "2026-12-16");
      await privacy.updatePrivacySettings(u.d, { activityVisibility: "nobody" });
    });

    it("this month by visit days (Lima dates); no TNT link → trained days; equal scores split by trained days", async () => {
      const result = await ranking.getFriendsRanking(u.a);
      // ana 3 visits (Dec 13, 14, 15) and 1 trained day; beto 3 visits, 0 trained days → ana ahead.
      expect(result).toEqual({
        month: DECEMBER,
        total: 3,
        entries: [row("ana", true, 3, 1), row("beto", false, 3, 2), row("carla", false, 2, 3, "workouts")],
        viewer: row("ana", true, 3, 1),
        viewerIsTrainer: false,
      });

      const keys = allKeys(result);
      expect([...keys].sort()).toEqual(["count", "end", "entries", "image", "key", "metric", "month", "name", "person", "rank", "self", "start", "total", "username", "viewer", "viewerIsTrainer"]);
      for (const id of Object.values(u)) expect(JSON.stringify(result)).not.toContain(id);
    });

    it("equal on both scores → same rank", async () => {
      await trained(u.b, "2026-12-16");
      // ana 3 visits + 1 trained day; beto 3 visits + 1 trained day.
      expect((await ranking.getFriendsRanking(u.a)).entries).toEqual([row("ana", true, 3, 1), row("beto", false, 3, 1), row("carla", false, 2, 3, "workouts")]);
    });

    it("privacy: activity 'nobody' and not sharing workouts or routine exclude a friend", async () => {
      await privacy.updatePrivacySettings(u.d, { activityVisibility: "friends" });
      // dani ties beto on visits and trained days; usernames only order rows inside the tie.
      expect((await ranking.getFriendsRanking(u.a)).entries.map((e) => [e.person.username, e.rank])).toEqual([
        ["ana", 1],
        ["beto", 2],
        ["dani", 2],
        ["carla", 4],
      ]);

      await privacy.updatePrivacySettings(u.b, { shareWorkouts: false });
      await privacy.updatePrivacySettings(u.d, { shareRoutine: false });
      expect((await ranking.getFriendsRanking(u.a)).entries.map((e) => e.person.username)).toEqual(["ana", "carla"]);

      await privacy.updatePrivacySettings(u.c, { activityVisibility: "nobody" });
      // Only the viewer is left: no ranking (the UI invites friends).
      expect((await ranking.getFriendsRanking(u.a)).entries).toEqual([]);
    });

    it("a revoked TNT link, or TNT off, scores trained days instead", async () => {
      await db.update(schema.tntMemberLinks).set({ revokedAt: new Date() }).where(eq(schema.tntMemberLinks.userId, u.b));
      expect((await ranking.getFriendsRanking(u.a)).entries).toEqual([
        row("ana", true, 3, 1),
        row("carla", false, 2, 2, "workouts"),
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
      const small = await ranking.getFriendsRanking(u.e, TODAY, before.db);
      expect(small.entries).toEqual([]);

      // eva with two sharing friends, then with four.
      await befriend(u.e, "eva", u.a, "ana");
      await befriend(u.e, "eva", u.b, "beto");
      const two = countingDb();
      expect((await ranking.getFriendsRanking(u.e, TODAY, two.db)).entries).toHaveLength(3);
      await befriend(u.e, "eva", u.c, "carla");
      await befriend(u.e, "eva", u.d, "dani");
      const four = countingDb();
      expect((await ranking.getFriendsRanking(u.e, TODAY, four.db)).entries).toHaveLength(5);
      expect(four.queries()).toBe(two.queries());
      expect(two.queries()).toBeGreaterThan(0);
    });
    it("trainers never take part: a trainer friend with the most visits is left out and the next member is #1", async () => {
      // beto would lead with 5 visits, but he is a trainer.
      await visited(u.b, "2026-12-10", "2026-12-11");
      expect((await ranking.getFriendsRanking(u.a)).entries.map((e) => [e.person.username, e.rank])).toEqual([
        ["beto", 1],
        ["ana", 2],
        ["carla", 3],
      ]);
      await makeTrainer(u.b);
      expect(await ranking.getFriendsRanking(u.a)).toEqual({
        month: DECEMBER,
        total: 2,
        entries: [row("ana", true, 3, 1), row("carla", false, 2, 2, "workouts")],
        viewer: row("ana", true, 3, 1),
        viewerIsTrainer: false,
      });

      // A revoked trainer takes part again.
      await revokeTrainerRole(u.b);
      expect((await ranking.getFriendsRanking(u.a)).entries.map((e) => e.person.username)).toEqual(["beto", "ana", "carla"]);
    });

    it("a trainer viewer sees their friends ranked, without a row of their own", async () => {
      await makeTrainer(u.a);
      expect(await ranking.getFriendsRanking(u.a)).toEqual({
        month: DECEMBER,
        total: 2,
        entries: [row("beto", false, 3, 1), row("carla", false, 2, 2, "workouts")],
        viewer: null,
        viewerIsTrainer: true,
      });
      // With a single sharing friend left there is nothing to compare.
      await privacy.updatePrivacySettings(u.c, { activityVisibility: "nobody" });
      expect(await ranking.getFriendsRanking(u.a)).toEqual({ month: DECEMBER, total: 0, entries: [], viewer: null, viewerIsTrainer: true });

      // Revoked: back in the ranking.
      await revokeTrainerRole(u.a);
      const back = await ranking.getFriendsRanking(u.a);
      expect(back.viewerIsTrainer).toBe(false);
      expect(back.viewer).toEqual(row("ana", true, 3, 1));
    });

    it("trainers among the friends do not change the number of queries", async () => {
      await privacy.updatePrivacySettings(u.d, { activityVisibility: "friends" });
      const none = countingDb();
      await ranking.getFriendsRanking(u.a, TODAY, none.db);
      await makeTrainer(u.b);
      await makeTrainer(u.d);
      const some = countingDb();
      expect((await ranking.getFriendsRanking(u.a, TODAY, some.db)).total).toBe(2);
      expect(some.queries()).toBe(none.queries());
    });
  });

  // -------------------------------------------------------------------------
  describe("claimLastMonthRankingWins (friends)", () => {
    it("awards everyone tied at #1 of last month, once, as a 'together' achievement", async () => {
      // Last month (November): ana and beto 2 visits each, carla 1 trained day.
      await visited(u.a, "2026-11-03", "2026-11-30");
      await visited(u.b, "2026-11-01", "2026-11-12");
      await trained(u.c, "2026-11-09");
      // dani hides his activity: his 5 visits never beat ana in her ranking.
      await visited(u.d, "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06");
      await privacy.updatePrivacySettings(u.d, { activityVisibility: "nobody" });
      // Visits of this month (and of October) do not count for November.
      await visited(u.b, "2026-10-31", "2026-12-01", "2026-12-02");

      const unlocked = friendsWins(await ranking.claimLastMonthRankingWins(u.a));
      expect(unlocked).toEqual([
        { code: "ranking_month_friends_1:2026-11", title: "Puesto 1 entre amigos · Noviembre 2026", description: expect.any(String), xp: 50 },
      ]);
      expect(await ranking.claimLastMonthRankingWins(u.a)).toEqual([]);
      expect(await rankingCodes(u.a)).toEqual([{ code: "ranking_month_friends_1:2026-11", title: "Puesto 1 entre amigos · Noviembre 2026", xp: 50 }]);

      // The tie: beto earns it too when he opens his ranking; carla (1 trained day vs ana's 2 visits) does not.
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.b))).toHaveLength(1);
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.c))).toEqual([]);

      const { achievementCategory } = await import("@/domain/achievementLog");
      expect(achievementCategory("ranking_month_friends_1:2026-11")).toBe("together");
      const gamification = await import("@/server/gamification/service");
      const log = await gamification.getAchievementLog(u.a, { category: "together" });
      expect(log.months.flatMap((m) => m.items.map((i) => i.code))).toContain("ranking_month_friends_1:2026-11");
    });

    it("trainers never win: the best member who is not a trainer is #1 and wins", async () => {
      // November: beto (a trainer) 4 visits, ana 2, carla 1 trained day.
      await visited(u.b, "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05");
      await visited(u.a, "2026-11-03", "2026-11-30");
      await trained(u.c, "2026-11-09");
      await makeTrainer(u.b);

      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.b))).toEqual([]);
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.a)).map((a) => a.code)).toEqual(["ranking_month_friends_1:2026-11"]);
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.c))).toEqual([]);
      expect(await rankingCodes(u.b)).toEqual([]);
    });

    it("no award below #1, at zero, or with fewer than two people", async () => {
      await visited(u.b, "2026-11-04");
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.a))).toEqual([]);

      // Everyone at zero in October: a tie at #1 with nothing done earns nothing.
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.a, "2026-11-10"))).toEqual([]);

      // eva went every day but has no friends: nobody to beat.
      await visited(u.e, "2026-11-02", "2026-11-03", "2026-11-04");
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.e))).toEqual([]);

      // carla's ranking is carla and ana, both at zero (beto is not her friend): nothing.
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.c))).toEqual([]);
      expect(await rankingCodes(u.a)).toEqual([]);
    });

    it("the current month never counts until it is finished; December is claimed in January", async () => {
      await visited(u.a, "2026-12-02", "2026-12-20");
      await visited(u.b, "2026-12-10");
      // Still inside December: it is not finished yet (November is empty).
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.a, "2026-12-31"))).toEqual([]);
      // January 1 and 2 leave time for late syncs: nothing is judged or recorded yet.
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.a, "2027-01-01"))).toEqual([]);
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.a, "2027-01-02"))).toEqual([]);
      // From January 3, December is judged.
      const unlocked = friendsWins(await ranking.claimLastMonthRankingWins(u.a, "2027-01-03"));
      expect(unlocked.map((a) => [a.code, a.title])).toEqual([["ranking_month_friends_1:2026-12", "Puesto 1 entre amigos · Diciembre 2026"]]);
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.b, "2027-01-03"))).toEqual([]);

      // On New Year's Day the app clock's current month is January: everyone starts at zero.
      const january = await onDate("2027-01-01", () => ranking.getFriendsRanking(u.a));
      expect(january).toEqual({
        month: { start: "2027-01-01", end: "2027-01-31", key: "2027-01" },
        total: 4,
        entries: [row("ana", true, 0, 1), row("beto", false, 0, 1), row("carla", false, 0, 1, "workouts"), row("dani", false, 0, 1)],
        viewer: row("ana", true, 0, 1),
        viewerIsTrainer: false,
      });
    });

    it("each month is checked once per person; the next month is checked again", async () => {
      // November: nothing yet, so no win; the check is recorded.
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.a))).toEqual([]);
      const checked = async () =>
        (await db.select({ month: schema.users.rankingCheckedMonth }).from(schema.users).where(eq(schema.users.id, u.a)))[0]?.month;
      expect(await checked()).toBe("2026-11");
      // Visits synced later do not reopen November (best effort, no recount on every load)...
      await visited(u.a, "2026-11-03", "2026-11-30");
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.a))).toEqual([]);
      // ...while someone checked for the first time counts everything synced so far.
      await visited(u.b, "2026-11-04", "2026-11-05", "2026-11-06");
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.b)).map((a) => a.code)).toEqual(["ranking_month_friends_1:2026-11"]);
      // December is a new month: checked again in January.
      await visited(u.a, "2026-12-02");
      const january = friendsWins(await ranking.claimLastMonthRankingWins(u.a, "2027-01-03"));
      expect(january.map((a) => a.code)).toEqual(["ranking_month_friends_1:2026-12"]);
      expect(await checked()).toBe("2026-12");
    });

    it("weekly wins of the earlier ranking are no longer awarded but still render", async () => {
      await db.insert(schema.achievements).values({ userId: u.a, code: "ranking_week_1:2026-W50", title: "Puesto 1 · semana 50", xp: 50 });
      await visited(u.a, "2026-12-08", "2026-12-10");
      expect(friendsWins(await ranking.claimLastMonthRankingWins(u.a))).toEqual([]);
      const gamification = await import("@/server/gamification/service");
      const log = await gamification.getAchievementLog(u.a, { category: "together" });
      expect(log.months.flatMap((m) => m.items.map((i) => [i.code, i.category]))).toEqual([["ranking_week_1:2026-W50", "together"]]);
    });
  });
});
