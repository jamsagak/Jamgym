/**
 * "Entrenar juntos" weekly plan-adherence ranking against a real Postgres (runs only with
 * TEST_DATABASE_URL; the database is wiped): who takes part (friends sharing workouts and
 * routine, with an active routine), nobody listed with 0, fewer than two → empty,
 * competition ranking, the on-time rule for back-filled logs, routines started mid-week,
 * the self-only "Tu semana" progress, and that payloads carry no internal ids.
 * No network calls.
 */
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestUser, truncateTables } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TEST_URL = process.env.TEST_DATABASE_URL;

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

describe.skipIf(!TEST_URL)("train together: weekly ranking (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let friends: typeof import("@/server/social/friends");
  let privacy: typeof import("@/server/social/privacy");
  let ranking: typeof import("@/server/together/ranking");
  let workoutsRepo: typeof import("@/server/workouts/repository");
  let routinesRepo: typeof import("@/server/routines/repository");
  let workouts: typeof import("@/server/workouts/service");
  let addDays: typeof import("@/domain/dates").addDays;
  let isoWeekKey: typeof import("@/domain/dates").isoWeekKey;
  let isoWeekRange: typeof import("@/domain/dates").isoWeekRange;
  let benchId = "";
  let walkId = "";

  // ana (A, the viewer) Mon/Wed/Fri, beto (B) Mon/Wed/Fri, carla (C) Mon/Tue,
  // dani (D) Tue/Thu; eva (E) only has an inactive routine.
  const u = { a: "", b: "", c: "", d: "", e: "" };
  let todayStr = "";
  /** Day `n` (1 = Monday … 7 = Sunday) of last week, the week the ranking shows by default. */
  let lastWeek: (n: number) => string = () => "";

  async function befriend(x: string, xUsername: string, y: string, yUsername: string) {
    await friends.sendFriendRequest(x, yUsername);
    expect(await friends.sendFriendRequest(y, xUsername)).toBe("accepted");
  }

  /**
   * A workout on `performedOn` with one strength set (or cardio log) written at `loggedAt`
   * (default: noon that day, i.e. logged on time).
   */
  async function trained(userId: string, performedOn: string, opts: { loggedAt?: Date; cardio?: boolean } = {}) {
    const loggedAt = opts.loggedAt ?? new Date(`${performedOn}T12:00:00`);
    const [w] = await db.insert(schema.workouts).values({ userId, performedOn }).returning({ id: schema.workouts.id });
    if (opts.cardio) {
      await db.insert(schema.cardioLogs).values({ workoutId: w!.id, exerciseId: walkId, durationMin: 30, loggedAt });
    } else {
      await db.insert(schema.strengthSets).values({ workoutId: w!.id, exerciseId: benchId, setNumber: 1, weightKg: 20, reps: 8, loggedAt });
    }
  }

  const row = (username: string, self: boolean, planned: number, done: number, rank: number) => ({
    person: expect.objectContaining({ username }),
    self,
    planned,
    done,
    rank,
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
    friends = await import("@/server/social/friends");
    privacy = await import("@/server/social/privacy");
    ranking = await import("@/server/together/ranking");
    workoutsRepo = await import("@/server/workouts/repository");
    routinesRepo = await import("@/server/routines/repository");
    workouts = await import("@/server/workouts/service");
    ({ addDays, isoWeekKey, isoWeekRange } = await import("@/domain/dates"));
    todayStr = (await import("@/server/clock")).today();
    const monday = isoWeekRange(addDays(todayStr, -7)).start;
    lastWeek = (n) => addDays(monday, n - 1);

    u.a = await createTestUser("ana@example.com", "ana");
    u.b = await createTestUser("beto@example.com", "beto");
    u.c = await createTestUser("carla@example.com", "carla");
    u.d = await createTestUser("dani@example.com", "dani");
    u.e = await createTestUser("eva@example.com", "eva");

    const exercises = await import("@/server/exercises/service");
    const routines = await import("@/server/routines/service");
    const [bench] = await exercises.findExercises(u.a, "press de banca");
    const [walk] = await exercises.findExercises(u.a, "caminata en cinta");
    benchId = bench!.id;
    walkId = walk!.id;
    const routine = (name: string, weekdays: number[], activate = true) => ({
      name,
      activate,
      days: weekdays.map((dayOfWeek) => ({
        dayOfWeek,
        title: `Día ${dayOfWeek}`,
        exercises: [{ exerciseId: bench!.id, sets: 3, repMin: 8, repMax: 10 }],
      })),
    });
    await routines.createRoutine(u.a, routine("Rutina de Ana", [1, 3, 5]));
    await routines.createRoutine(u.b, routine("Rutina de Beto", [1, 3, 5]));
    await routines.createRoutine(u.c, routine("Rutina de Carla", [1, 2]));
    await routines.createRoutine(u.d, routine("Rutina de Dani", [2, 4]));
    await routines.createRoutine(u.e, routine("Rutina guardada de Eva", [1, 2, 3], false));
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table workouts, notifications, friendships, user_blocks, user_privacy, achievements cascade`);
    // Every routine started long ago unless a test says otherwise.
    await db.execute(sql`update routines set created_at = now() - interval '60 days'`);
  });

  afterAll(async () => {
    await closeDb?.();
  });

  // -------------------------------------------------------------------------
  describe("batched repository helpers", () => {
    it("getActiveRoutineRows returns only active routines, keyed by user", async () => {
      const rows = await routinesRepo.getActiveRoutineRows(db, [u.a, u.c, u.e, u.a]);
      expect([...rows.keys()].sort()).toEqual([u.a, u.c].sort());
      expect(rows.get(u.c)!.days.map((d) => d.dayOfWeek)).toEqual([1, 2]);
      expect((await routinesRepo.getActiveRoutineRows(db, [])).size).toBe(0);
    });

    it("getTrainedDatesForUsers: distinct dates per user; onTimeOnly drops logs made after the next day", async () => {
      await trained(u.a, lastWeek(1));
      await trained(u.a, lastWeek(1));
      await trained(u.a, lastWeek(2), { loggedAt: new Date(`${lastWeek(3)}T12:00:00`) });
      await trained(u.a, lastWeek(3), { loggedAt: new Date() });
      await trained(u.b, lastWeek(5), { cardio: true });
      await trained(u.b, addDays(lastWeek(1), -1));

      const all = await workoutsRepo.getTrainedDatesForUsers(db, [u.a, u.b, u.c], lastWeek(1), lastWeek(7));
      expect(all.get(u.a)).toEqual([lastWeek(1), lastWeek(2), lastWeek(3)]);
      expect(all.get(u.b)).toEqual([lastWeek(5)]);
      expect(all.has(u.c)).toBe(false);

      const onTime = await workoutsRepo.getTrainedDatesForUsers(db, [u.a, u.b], lastWeek(1), lastWeek(7), { onTimeOnly: true });
      expect(onTime.get(u.a)).toEqual([lastWeek(1), lastWeek(2)]);
      expect(onTime.get(u.b)).toEqual([lastWeek(5)]);
    });
  });

  // -------------------------------------------------------------------------
  describe("getWeeklyRanking", () => {
    it("ranks last week's sessions done vs planned (competition ranking); payloads carry no internal ids", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await befriend(u.a, "ana", u.c, "carla");
      await befriend(u.a, "ana", u.d, "dani");
      // ana 2/3; beto trains 4 days of a 3-day plan → 3/3; carla 1/2; dani 1/2 (any weekday counts).
      await trained(u.a, lastWeek(1));
      await trained(u.a, lastWeek(3));
      for (const n of [1, 2, 3, 4]) await trained(u.b, lastWeek(n));
      await trained(u.c, lastWeek(1));
      await trained(u.d, lastWeek(7));

      const result = await ranking.getWeeklyRanking(u.a);
      expect(result).toEqual({
        weekKey: isoWeekKey(lastWeek(1)),
        entries: [row("beto", false, 3, 3, 1), row("ana", true, 3, 2, 2), row("carla", false, 2, 1, 3), row("dani", false, 2, 1, 3)],
      });

      const keys = allKeys(result);
      expect(keys.has("userId")).toBe(false);
      expect([...keys].sort()).toEqual(["done", "entries", "image", "name", "person", "planned", "rank", "self", "username", "weekKey"]);
      expect(JSON.stringify(result)).not.toContain(u.b);
    });

    it("only friends sharing both workouts and routine, with an active routine, take part", async () => {
      for (const [id, name] of [
        [u.b, "beto"],
        [u.c, "carla"],
        [u.d, "dani"],
        [u.e, "eva"],
      ] as const) {
        await befriend(u.a, "ana", id, name);
        await trained(id, lastWeek(1));
      }
      await trained(u.a, lastWeek(1));
      await privacy.updatePrivacySettings(u.b, { shareRoutine: false });
      await privacy.updatePrivacySettings(u.c, { shareWorkouts: false });
      await privacy.updatePrivacySettings(u.d, { activityVisibility: "nobody" });
      // eva shares everything but her only routine is inactive.

      expect((await ranking.getWeeklyRanking(u.a)).entries).toEqual([]);

      await privacy.updatePrivacySettings(u.d, { activityVisibility: "friends" });
      expect((await ranking.getWeeklyRanking(u.a)).entries).toEqual([row("dani", false, 2, 1, 1), row("ana", true, 3, 1, 2)]);
    });

    it("strangers and blocked people never appear", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await trained(u.a, lastWeek(1));
      await trained(u.b, lastWeek(1));
      await trained(u.c, lastWeek(1));
      expect((await ranking.getWeeklyRanking(u.a)).entries.map((e) => e.person.username)).toEqual(["ana", "beto"]);

      await friends.blockUser(u.b, "ana");
      expect((await ranking.getWeeklyRanking(u.a)).entries).toEqual([]);
    });

    it("nobody is listed with 0, the viewer included", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await befriend(u.a, "ana", u.c, "carla");
      await befriend(u.a, "ana", u.d, "dani");
      await trained(u.b, lastWeek(1));
      await trained(u.c, lastWeek(1));
      await trained(u.c, lastWeek(2));

      const { entries } = await ranking.getWeeklyRanking(u.a);
      expect(entries).toEqual([row("carla", false, 2, 2, 1), row("beto", false, 3, 1, 2)]);
      expect(entries.some((e) => e.self || e.done === 0)).toBe(false);
    });

    it("fewer than two people left → empty", async () => {
      expect(await ranking.getWeeklyRanking(u.a)).toEqual({ weekKey: isoWeekKey(lastWeek(1)), entries: [] });

      await befriend(u.a, "ana", u.b, "beto");
      await trained(u.a, lastWeek(1));
      expect((await ranking.getWeeklyRanking(u.a)).entries).toEqual([]);
      await trained(u.b, lastWeek(3));
      expect((await ranking.getWeeklyRanking(u.a)).entries).toHaveLength(2);
    });

    it("late back-dated logs do not count; next-day logs and on-time cardio do", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      // beto: Monday on time, Tuesday logged on Wednesday (grace day), Wednesday logged today (late).
      await trained(u.b, lastWeek(1));
      await trained(u.b, lastWeek(2), { loggedAt: new Date(`${lastWeek(3)}T12:00:00`) });
      await trained(u.b, lastWeek(3), { loggedAt: new Date() });
      // ana: Monday logged today (late), Friday cardio on time.
      await trained(u.a, lastWeek(1), { loggedAt: new Date() });
      await trained(u.a, lastWeek(5), { cardio: true });

      expect((await ranking.getWeeklyRanking(u.a)).entries).toEqual([row("beto", false, 3, 2, 1), row("ana", true, 3, 1, 2)]);
    });

    it("a routine created mid-week only plans from that day on", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await db
        .update(schema.routines)
        .set({ createdAt: new Date(`${lastWeek(3)}T12:00:00`) })
        .where(eq(schema.routines.userId, u.a));
      // ana's Mon/Wed/Fri routine started on Wednesday: planned 2; Monday's session is before it.
      await trained(u.a, lastWeek(1));
      await trained(u.a, lastWeek(3));
      await trained(u.b, lastWeek(1));

      expect((await ranking.getWeeklyRanking(u.a)).entries).toEqual([row("ana", true, 2, 1, 1), row("beto", false, 3, 1, 2)]);
    });

    it("an explicit week can be asked for", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const twoWeeksAgo = addDays(lastWeek(1), -7);
      await trained(u.a, twoWeeksAgo);
      await trained(u.b, twoWeeksAgo);
      await trained(u.b, addDays(twoWeeksAgo, 2));

      expect(await ranking.getWeeklyRanking(u.a, addDays(twoWeeksAgo, 4))).toEqual({
        weekKey: isoWeekKey(twoWeeksAgo),
        entries: [row("beto", false, 3, 2, 1), row("ana", true, 3, 1, 2)],
      });
      expect((await ranking.getWeeklyRanking(u.a)).entries).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe("getMyWeekProgress", () => {
    it("null without an active routine", async () => {
      expect(await ranking.getMyWeekProgress(u.e)).toBeNull();
    });

    it("this week's own done vs planned, counting a log made today", async () => {
      expect(await ranking.getMyWeekProgress(u.a)).toEqual({ planned: 3, done: 0, startsOn: null });
      await workouts.logWorkout(u.a, { strength: [{ exerciseId: benchId, sets: [{ weightKg: 20, reps: 8 }] }] });
      expect(await ranking.getMyWeekProgress(u.a)).toEqual({ planned: 3, done: 1, startsOn: null });
    });

    it("a past week uses the same on-time rule as the ranking", async () => {
      await trained(u.a, lastWeek(1));
      await trained(u.a, lastWeek(3), { loggedAt: new Date() });
      expect(await ranking.getMyWeekProgress(u.a, lastWeek(4))).toEqual({ planned: 3, done: 1, startsOn: null });
    });

    it("a routine created after the week's training days says when it starts and counts nothing before it", async () => {
      // ana's Mon/Wed/Fri routine was created on Saturday; she trained on Monday, before it existed.
      await db
        .update(schema.routines)
        .set({ createdAt: new Date(`${lastWeek(6)}T12:00:00`) })
        .where(eq(schema.routines.userId, u.a));
      await trained(u.a, lastWeek(1));
      expect(await ranking.getMyWeekProgress(u.a, lastWeek(6))).toEqual({ planned: 0, done: 0, startsOn: addDays(lastWeek(1), 7) });
      // The following week counts in full.
      expect(await ranking.getMyWeekProgress(u.a, addDays(lastWeek(1), 7))).toEqual({ planned: 3, done: 0, startsOn: null });
    });

    it("days before the routine started never enter the ranking", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await db
        .update(schema.routines)
        .set({ createdAt: new Date(`${lastWeek(6)}T12:00:00`) })
        .where(eq(schema.routines.userId, u.a));
      await trained(u.a, lastWeek(1));
      await trained(u.a, lastWeek(3));
      await trained(u.b, lastWeek(1));
      // ana planned nothing last week (her routine began on Saturday): only beto qualifies → no ranking.
      expect((await ranking.getWeeklyRanking(u.a)).entries).toEqual([]);
    });
  });
});
