/**
 * "Entrenar juntos" consistency challenges against a real Postgres (runs only with
 * TEST_DATABASE_URL; the database is wiped): create / accept / decline / cancel with their
 * notifications, target snapshots and the start/end weeks, friend-only and block rules,
 * caps and the rate limit, lazy finish / expiry, the completion achievement awarded once
 * from writeEntries (on-time logs only), the early finish when both missed a week, the
 * privacy of the friend's side, that payloads carry no internal ids, and that the server
 * actions authorize ids against the session user. No network calls.
 */
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/server/users/service";
import { createTestUser, truncateTables } from "./helpers";

// Server actions read the user from the session: tests choose who is signed in.
const session = vi.hoisted(() => ({ user: null as AppUser | null }));
vi.mock("@/server/users/currentUser", () => ({
  requireUser: async () => {
    if (!session.user) throw new Error("no session");
    return session.user;
  },
  getCurrentUser: async () => session.user,
}));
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

describe.skipIf(!TEST_URL)("train together: consistency challenges (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let friends: typeof import("@/server/social/friends");
  let privacy: typeof import("@/server/social/privacy");
  let notifications: typeof import("@/server/social/notifications");
  let challenges: typeof import("@/server/together/challenges");
  let actions: typeof import("@/app/juntos/actions");
  let workouts: typeof import("@/server/workouts/service");
  let addDays: typeof import("@/domain/dates").addDays;
  let isoWeekRange: typeof import("@/domain/dates").isoWeekRange;
  let nextMonday: typeof import("@/domain/together").nextMonday;
  let benchId = "";

  // ana (A) Mon/Wed/Fri, beto (B) Wed/Fri/Sat, dani (D) Tue/Thu; carla (C) and eva (E) have no routine.
  const u = { a: "", b: "", c: "", d: "", e: "" };
  let todayStr = "";
  /** Monday of the current ISO week. */
  let thisMonday = "";
  /** Monday of last ISO week. */
  let lastMonday = "";

  const asUser = (id: string, username: string): AppUser => ({
    id,
    name: username,
    email: `${username}@example.com`,
    image: null,
    username,
    isOwner: false,
    isAdmin: false,
    coachAccess: "enabled" as const,
  });

  async function befriend(x: string, xUsername: string, y: string, yUsername: string) {
    await friends.sendFriendRequest(x, yUsername);
    expect(await friends.sendFriendRequest(y, xUsername)).toBe("accepted");
  }

  /** Inserts a challenge row directly (history, caps and running challenges the API cannot create). */
  async function insertChallenge(values: {
    creatorId: string;
    opponentId: string;
    weeks?: 2 | 4;
    status?: "pending" | "active" | "finished" | "declined" | "cancelled" | "expired";
    startWeek?: string | null;
    creatorTarget?: number;
    opponentTarget?: number | null;
    createdAt?: Date;
  }): Promise<string> {
    const weeks = values.weeks ?? 2;
    const startWeek = values.startWeek ?? null;
    const [row] = await db
      .insert(schema.consistencyChallenges)
      .values({
        weeks,
        creatorTarget: 1,
        opponentTarget: startWeek ? 1 : null,
        endWeek: startWeek ? addDays(startWeek, 7 * (weeks - 1)) : null,
        ...values,
        startWeek,
      })
      .returning({ id: schema.consistencyChallenges.id });
    return row!.id;
  }

  async function challengeRow(id: string) {
    const [row] = await db.select().from(schema.consistencyChallenges).where(eq(schema.consistencyChallenges.id, id));
    return row!;
  }

  /** The user's challenge notifications as shown in the list. */
  async function challengeNotes(userId: string) {
    return (await notifications.listNotifications(userId)).filter((n) => n.type.startsWith("challenge_"));
  }

  /** A workout on `performedOn` with one strength set written at `loggedAt` (default: noon that day, on time). */
  async function trained(userId: string, performedOn: string, loggedAt: Date = new Date(`${performedOn}T12:00:00`)) {
    const [w] = await db.insert(schema.workouts).values({ userId, performedOn }).returning({ id: schema.workouts.id });
    await db.insert(schema.strengthSets).values({ workoutId: w!.id, exerciseId: benchId, setNumber: 1, weightKg: 20, reps: 8, loggedAt });
  }

  /** One strength log through the real award path (today unless `performedOn` is given). */
  function logBench(userId: string, performedOn?: string) {
    return workouts.logWorkout(userId, { performedOn, strength: [{ exerciseId: benchId, sets: [{ weightKg: 20, reps: 8 }] }] });
  }

  async function challengeCodesOf(userId: string): Promise<string[]> {
    const rows = await db
      .select({ code: schema.achievements.code })
      .from(schema.achievements)
      .where(and(eq(schema.achievements.userId, userId), sql`${schema.achievements.code} like 'challenge:%'`));
    return rows.map((r) => r.code);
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
    notifications = await import("@/server/social/notifications");
    challenges = await import("@/server/together/challenges");
    actions = await import("@/app/juntos/actions");
    workouts = await import("@/server/workouts/service");
    ({ addDays, isoWeekRange } = await import("@/domain/dates"));
    ({ nextMonday } = await import("@/domain/together"));
    todayStr = (await import("@/server/clock")).today();
    thisMonday = isoWeekRange(todayStr).start;
    lastMonday = addDays(thisMonday, -7);

    u.a = await createTestUser("ana@example.com", "ana");
    u.b = await createTestUser("beto@example.com", "beto");
    u.c = await createTestUser("carla@example.com", "carla");
    u.d = await createTestUser("dani@example.com", "dani");
    u.e = await createTestUser("eva@example.com", "eva");

    const exercises = await import("@/server/exercises/service");
    const routines = await import("@/server/routines/service");
    const [bench] = await exercises.findExercises(u.a, "press de banca");
    benchId = bench!.id;
    const routine = (name: string, weekdays: number[]) => ({
      name,
      days: weekdays.map((dayOfWeek) => ({
        dayOfWeek,
        title: `Día ${dayOfWeek}`,
        exercises: [{ exerciseId: bench!.id, sets: 3, repMin: 8, repMax: 10 }],
      })),
    });
    await routines.createRoutine(u.a, routine("Rutina de Ana", [1, 3, 5]));
    await routines.createRoutine(u.b, routine("Rutina de Beto", [3, 5, 6]));
    await routines.createRoutine(u.d, routine("Rutina de Dani", [2, 4]));
  });

  beforeEach(async () => {
    session.user = null;
    challenges.challengeRateLimiter.reset();
    await db.execute(
      sql`truncate table training_invites, consistency_challenges, notifications, friendships, user_blocks, user_privacy, achievements, workouts cascade`,
    );
  });

  afterAll(async () => {
    await closeDb?.();
  });

  // -------------------------------------------------------------------------
  describe("lifecycle and notifications", () => {
    it("create → accept snapshots both targets, starts next Monday and notifies the creator", async () => {
      await befriend(u.a, "ana", u.d, "dani");
      const { id } = await challenges.createChallenge(u.a, "dani", 4);

      let row = await challengeRow(id);
      expect(row).toMatchObject({ status: "pending", weeks: 4, creatorTarget: 3, opponentTarget: null, startWeek: null, endWeek: null });
      expect(await challengeNotes(u.d)).toMatchObject([
        { type: "challenge_invite", read: false, href: "/juntos#retos", text: "ana te reta a cumplir tu plan 4 semanas seguidas." },
      ]);
      expect(await challenges.listChallenges(u.d)).toMatchObject([{ id, state: "pending_in", startWeek: null, me: null, them: null }]);
      expect(await challenges.listChallenges(u.a)).toMatchObject([{ id, state: "pending_out" }]);

      // Only the opponent can answer.
      await expect(challenges.respondChallenge(u.a, id, "accept")).rejects.toThrow(/ya no está disponible/);
      await expect(challenges.respondChallenge(u.b, id, "accept")).rejects.toThrow(/ya no está disponible/);
      await challenges.respondChallenge(u.d, id, "accept");
      await expect(challenges.respondChallenge(u.d, id, "accept")).rejects.toThrow(/ya no está disponible/);

      row = await challengeRow(id);
      const start = nextMonday(todayStr);
      expect(row).toMatchObject({ status: "active", creatorTarget: 3, opponentTarget: 2, startWeek: start, endWeek: addDays(start, 21) });
      expect(row.respondedAt).not.toBeNull();
      expect(row.endedAt).toBeNull();
      expect(await challengeNotes(u.d)).toMatchObject([{ type: "challenge_invite", read: true }]);
      expect(await challengeNotes(u.a)).toMatchObject([
        { type: "challenge_accepted", read: false, href: "/juntos#retos", text: "dani aceptó tu reto. Empieza el lunes." },
      ]);

      // Not started yet: every week upcoming, for both sides.
      const [view] = await challenges.listChallenges(u.a);
      expect(view).toMatchObject({ id, state: "active", weeks: 4, startWeek: start });
      expect(view!.me!.weeks.map((w) => [w.target, w.state])).toEqual(Array(4).fill([3, "upcoming"]));
      expect(view!.them!.weeks.map((w) => w.target)).toEqual([2, 2, 2, 2]);
    });

    it("decline notifies nobody and marks the invite read; the pair can challenge again", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const { id } = await challenges.createChallenge(u.a, "beto", 2);
      await challenges.respondChallenge(u.b, id, "decline");

      expect((await challengeRow(id)).status).toBe("declined");
      expect(await challengeNotes(u.a)).toEqual([]);
      expect(await challengeNotes(u.b)).toMatchObject([{ type: "challenge_invite", read: true }]);
      expect(await challenges.listChallenges(u.b)).toMatchObject([{ id, state: "declined", me: null, them: null }]);
      await expect(challenges.createChallenge(u.a, "beto", 2)).resolves.toMatchObject({ id: expect.any(String) });
    });

    it("cancel: a pending one deletes the invite notification; an active one by either side; nobody is notified", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const pending = await challenges.createChallenge(u.a, "beto", 2);
      await expect(challenges.cancelChallenge(u.c, pending.id)).rejects.toThrow(/ya no está disponible/);
      await challenges.cancelChallenge(u.a, pending.id);
      const row = await challengeRow(pending.id);
      expect(row).toMatchObject({ status: "cancelled", cancelledById: u.a });
      expect(row.endedAt).not.toBeNull();
      expect(await challengeNotes(u.b)).toEqual([]);
      await expect(challenges.cancelChallenge(u.a, pending.id)).rejects.toThrow(/ya no está disponible/);
      await expect(challenges.respondChallenge(u.b, pending.id, "accept")).rejects.toThrow(/ya no está disponible/);

      const active = await challenges.createChallenge(u.a, "beto", 2);
      await challenges.respondChallenge(u.b, active.id, "accept");
      const notesBefore = (await db.select().from(schema.notifications)).length;
      await challenges.cancelChallenge(u.b, active.id);
      expect(await challengeRow(active.id)).toMatchObject({ status: "cancelled", cancelledById: u.b });
      expect((await db.select().from(schema.notifications)).length).toBe(notesBefore);
      expect(await challenges.listChallenges(u.a)).toMatchObject([
        { id: active.id, state: "cancelled", me: null, them: null },
        { id: pending.id, state: "cancelled" },
      ]);
    });

    it("an ended challenge cannot be cancelled: it is finished instead", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const id = await insertChallenge({ creatorId: u.a, opponentId: u.b, status: "active", startWeek: addDays(lastMonday, -14) });
      await expect(challenges.cancelChallenge(u.a, id)).rejects.toThrow(/ya no está disponible/);
      expect(await challenges.listChallenges(u.a)).toMatchObject([{ id, state: "finished" }]);
      expect((await challengeRow(id)).status).toBe("finished");
    });
  });

  // -------------------------------------------------------------------------
  describe("rules and caps", () => {
    it("friends only; blocked_by and unknown people are not found; weeks must be 2 or 4", async () => {
      await expect(challenges.createChallenge(u.a, "beto", 2)).rejects.toThrow("Solo puedes retar a tus amigos.");
      await expect(challenges.createChallenge(u.a, "nadie", 2)).rejects.toThrow("No encontré a esa persona.");
      await befriend(u.a, "ana", u.b, "beto");
      await expect(challenges.createChallenge(u.a, "beto", 3)).rejects.toThrow(/semanas/);
      await friends.blockUser(u.b, "ana");
      await expect(challenges.createChallenge(u.a, "beto", 2)).rejects.toThrow("No encontré a esa persona.");
      expect(await db.select().from(schema.consistencyChallenges)).toEqual([]);
    });

    it("creating and accepting need an active routine", async () => {
      await befriend(u.c, "carla", u.a, "ana");
      await expect(challenges.createChallenge(u.c, "ana", 2)).rejects.toThrow("Necesitas una rutina activa para retar.");
      const { id } = await challenges.createChallenge(u.a, "carla", 2);
      await expect(challenges.respondChallenge(u.c, id, "accept")).rejects.toThrow("Necesitas una rutina activa para aceptar el reto.");
      expect((await challengeRow(id)).status).toBe("pending");
      await challenges.respondChallenge(u.c, id, "decline");
      expect((await challengeRow(id)).status).toBe("declined");
    });

    it("one live challenge per pair, in either direction", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const { id } = await challenges.createChallenge(u.a, "beto", 2);
      await expect(challenges.createChallenge(u.a, "beto", 4)).rejects.toThrow("Ya tienen un reto en marcha.");
      await expect(challenges.createChallenge(u.b, "ana", 2)).rejects.toThrow("Ya tienen un reto en marcha.");
      await challenges.respondChallenge(u.b, id, "accept");
      await expect(challenges.createChallenge(u.b, "ana", 2)).rejects.toThrow("Ya tienen un reto en marcha.");
    });

    it("at most three live challenges per user, in either role", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await insertChallenge({ creatorId: u.a, opponentId: u.c });
      await insertChallenge({ creatorId: u.d, opponentId: u.a });
      const third = await insertChallenge({ creatorId: u.e, opponentId: u.a, status: "active", startWeek: thisMonday });
      await expect(challenges.createChallenge(u.a, "beto", 2)).rejects.toThrow(/demasiados retos en marcha/);
      await db.update(schema.consistencyChallenges).set({ status: "cancelled" }).where(eq(schema.consistencyChallenges.id, third));
      await expect(challenges.createChallenge(u.a, "beto", 2)).resolves.toMatchObject({ id: expect.any(String) });
    });

    it("at most five created per day, and five per minute", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      for (let i = 0; i < 5; i++) await insertChallenge({ creatorId: u.a, opponentId: u.c, status: "declined" });
      await expect(challenges.createChallenge(u.a, "beto", 2)).rejects.toThrow(/muchos retos hoy/);
      await db.execute(sql`update consistency_challenges set created_at = now() - interval '25 hours'`);
      await expect(challenges.createChallenge(u.a, "beto", 2)).resolves.toMatchObject({ id: expect.any(String) });

      challenges.challengeRateLimiter.reset();
      for (let i = 0; i < 5; i++) await expect(challenges.createChallenge(u.a, "beto", 3)).rejects.toThrow(/semanas/);
      await expect(challenges.createChallenge(u.a, "beto", 2)).rejects.toThrow("Vas muy rápido. Espera un momento.");
    });

    it("a finished challenge lets the pair challenge again", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      // Two weeks that ended more than a week ago: still stored as active.
      const old = await insertChallenge({ creatorId: u.a, opponentId: u.b, status: "active", startWeek: addDays(lastMonday, -14) });
      const { id } = await challenges.createChallenge(u.b, "ana", 2);
      const finished = await challengeRow(old);
      expect(finished.status).toBe("finished");
      expect(finished.endedAt).not.toBeNull();
      expect((await challenges.listChallenges(u.a)).map((v) => [v.id, v.state])).toEqual([
        [id, "pending_in"],
        [old, "finished"],
      ]);
    });

    it("a pending challenge expires after seven days", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const old = await insertChallenge({ creatorId: u.a, opponentId: u.b, creatorTarget: 3, createdAt: new Date(Date.now() - 8 * 86_400_000) });
      const fresh = await insertChallenge({ creatorId: u.d, opponentId: u.b, createdAt: new Date(Date.now() - 6 * 86_400_000) });
      await befriend(u.d, "dani", u.b, "beto");

      expect((await challenges.listChallenges(u.b)).map((v) => [v.id, v.state])).toEqual([
        [fresh, "pending_in"],
        [old, "expired"],
      ]);
      expect((await challengeRow(old)).endedAt).not.toBeNull();
      await expect(challenges.respondChallenge(u.b, old, "accept")).rejects.toThrow(/ya no está disponible/);
      await expect(challenges.createChallenge(u.a, "beto", 2)).resolves.toMatchObject({ id: expect.any(String) });
    });
  });

  // -------------------------------------------------------------------------
  describe("completion (writeEntries hook)", () => {
    it("hitting every week awards challenge:<id> once, to the person who logged", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      // Two weeks: last week and this one, one session a week each (the snapshot target,
      // although ana's routine now has three days).
      const id = await insertChallenge({ creatorId: u.a, opponentId: u.b, status: "active", startWeek: lastMonday });
      await trained(u.a, lastMonday);

      const first = await logBench(u.a);
      expect(first.unlocked.filter((a) => a.code.startsWith("challenge:"))).toMatchObject([
        { code: `challenge:${id}`, title: "Reto cumplido", description: "2 semanas cumpliendo tu plan.", xp: 20 },
      ]);
      const again = await logBench(u.a);
      expect(again.unlocked.filter((a) => a.code.startsWith("challenge:"))).toEqual([]);
      expect(await challengeCodesOf(u.a)).toEqual([`challenge:${id}`]);
      // Individual: beto has not trained, so nothing for him.
      expect(await challengeCodesOf(u.b)).toEqual([]);

      const [view] = await challenges.listChallenges(u.a);
      expect(view).toMatchObject({ id, state: "active", me: { completed: true, failed: false } });
      expect(view!.me!.weeks.map((w) => w.state)).toEqual(["hit", "hit"]);
      expect(view!.them!.weeks.map((w) => w.state)).toEqual(["missed", "current"]);
    });

    it("a back-dated log does not fix a missed week", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const id = await insertChallenge({ creatorId: u.a, opponentId: u.b, status: "active", startWeek: lastMonday });
      // Last Monday's workout is logged today (more than a day late). Beyond the 7-day
      // backdating window it is refused outright; within it, it counts for nothing.
      const late = await logBench(u.a, lastMonday).catch((error: Error) => {
        expect(error.message).toMatch(/últimos 7 días/);
        return null;
      });
      expect(late?.unlocked.map((a) => a.code) ?? []).not.toContain(`challenge:${id}`);
      const now = await logBench(u.a);
      expect(now.unlocked.map((a) => a.code)).not.toContain(`challenge:${id}`);
      expect(await challengeCodesOf(u.a)).toEqual([]);
      const [view] = await challenges.listChallenges(u.a);
      expect(view!.me).toMatchObject({ completed: false, failed: true });
    });

    it("undoing the completing workout revokes the achievement; logging again brings it back", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const id = await insertChallenge({ creatorId: u.a, opponentId: u.b, status: "active", startWeek: lastMonday });
      await trained(u.a, lastMonday);
      await logBench(u.a);
      expect(await challengeCodesOf(u.a)).toEqual([`challenge:${id}`]);
      await workouts.deleteLastWorkout(u.a);
      expect(await challengeCodesOf(u.a)).toEqual([]);
      expect((await logBench(u.a)).unlocked.map((a) => a.code)).toContain(`challenge:${id}`);
    });

    it("the last Sunday logged on the grace Monday still completes and awards the challenge", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      // Two weeks whose last Sunday is the day before `lastMonday` (its grace Monday).
      const startWeek = addDays(thisMonday, -21);
      const sunday = addDays(startWeek, 13);
      const graceMonday = addDays(sunday, 1);
      const id = await insertChallenge({ creatorId: u.a, opponentId: u.b, status: "active", startWeek });
      await trained(u.a, startWeek);
      // Sunday's workout, logged on Monday morning (on time: before the end of the next day).
      await trained(u.a, sunday, new Date(`${graceMonday}T09:00:00`));
      const [sundayWorkout] = await db
        .select()
        .from(schema.workouts)
        .where(and(eq(schema.workouts.userId, u.a), eq(schema.workouts.performedOn, sunday)));

      // The hook as writeEntries runs it on that Monday: it finalizes first, then evaluates.
      const unlocked = await challenges.evaluateChallenges(db, u.a, sundayWorkout!, graceMonday);
      expect(unlocked.map((a) => a.code)).toEqual([`challenge:${id}`]);
      expect((await challengeRow(id)).status).toBe("finished");
      expect(await challengeCodesOf(u.a)).toEqual([`challenge:${id}`]);
      expect(await challenges.listChallenges(u.a)).toMatchObject([{ id, state: "finished", me: { completed: true } }]);

      // Past the grace day the finished challenge is no longer evaluated.
      await db.execute(sql`delete from achievements where code = ${`challenge:${id}`}`);
      expect(await challenges.evaluateChallenges(db, u.a, sundayWorkout!, addDays(graceMonday, 1))).toEqual([]);
    });

    it("a challenge that has not started yet awards nothing", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await insertChallenge({ creatorId: u.a, opponentId: u.b, status: "active", startWeek: nextMonday(todayStr) });
      expect((await logBench(u.a)).unlocked.filter((a) => a.code.startsWith("challenge:"))).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe("views", () => {
    it("both sides missed a week: the challenge finishes early", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const id = await insertChallenge({ creatorId: u.a, opponentId: u.b, weeks: 4, status: "active", startWeek: lastMonday });
      expect(await challenges.listChallenges(u.a)).toMatchObject([{ id, state: "finished", me: { failed: true }, them: { failed: true } }]);
      const row = await challengeRow(id);
      expect(row.status).toBe("finished");
      expect(row.endedAt).not.toBeNull();

      // Only one side failed: it keeps running.
      await db.execute(sql`truncate table consistency_challenges`);
      const running = await insertChallenge({ creatorId: u.a, opponentId: u.b, weeks: 4, status: "active", startWeek: lastMonday });
      await trained(u.b, lastMonday);
      expect(await challenges.listChallenges(u.a)).toMatchObject([{ id: running, state: "active" }]);
      expect((await challengeRow(running)).status).toBe("active");
    });

    it("both missed a week but one side is private: it does not finish early", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      // The friend's progress is private to the viewer.
      await privacy.updatePrivacySettings(u.b, { shareRoutine: false });
      const id = await insertChallenge({ creatorId: u.a, opponentId: u.b, weeks: 4, status: "active", startWeek: lastMonday });
      expect(await challenges.listChallenges(u.a)).toMatchObject([{ id, state: "active", me: { failed: true }, them: null }]);
      // Nor from the private side: the viewer's own progress is what the friend cannot see.
      expect(await challenges.listChallenges(u.b)).toMatchObject([{ id, state: "active" }]);
      expect((await challengeRow(id)).status).toBe("active");
    });

    it("the friend's side is private unless they share both workouts and routine", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await insertChallenge({ creatorId: u.a, opponentId: u.b, status: "active", startWeek: thisMonday });
      const shown = await challenges.listChallenges(u.a);
      expect(shown[0]!.me).not.toBeNull();
      expect(shown[0]!.them).not.toBeNull();

      await privacy.updatePrivacySettings(u.b, { shareRoutine: false });
      const hidden = await challenges.listChallenges(u.a);
      expect(hidden[0]!.me).not.toBeNull();
      expect(hidden[0]!.them).toBeNull();
      // beto still sees his own progress and ana's.
      expect((await challenges.listChallenges(u.b))[0]!.them).not.toBeNull();

      await privacy.updatePrivacySettings(u.b, { shareRoutine: true, shareWorkouts: false });
      expect((await challenges.listChallenges(u.a))[0]!.them).toBeNull();
    });

    it("stale rows with former friends are never shown", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await insertChallenge({ creatorId: u.a, opponentId: u.c, status: "active", startWeek: thisMonday });
      await insertChallenge({ creatorId: u.b, opponentId: u.a, status: "finished", startWeek: lastMonday });
      expect((await challenges.listChallenges(u.a)).map((v) => v.person.username)).toEqual(["beto"]);
      expect(await challenges.listChallenges(u.c)).toEqual([]);
    });

    it("payloads carry no internal ids", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await befriend(u.a, "ana", u.d, "dani");
      await insertChallenge({ creatorId: u.a, opponentId: u.b, status: "active", startWeek: thisMonday });
      await insertChallenge({ creatorId: u.d, opponentId: u.a });
      const views = await challenges.listChallenges(u.a);
      expect(views).toHaveLength(2);
      expect(allKeys(views)).toEqual(
        new Set([
          "id",
          "person",
          "username",
          "name",
          "image",
          "weeks",
          "startWeek",
          "state",
          "me",
          "them",
          "weekKey",
          "start",
          "end",
          "done",
          "target",
          "completed",
          "failed",
          "finished",
        ]),
      );
      const json = JSON.stringify(views);
      for (const id of Object.values(u)) expect(json).not.toContain(id);
    });
  });

  // -------------------------------------------------------------------------
  describe("server actions", () => {
    it("act as the session user and authorize challenge ids against them", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      session.user = asUser(u.a, "ana");
      const created = await actions.createChallengeAction("beto", "2");
      expect(created).toMatchObject({ ok: true, data: { id: expect.any(String) } });
      const id = (created as { data: { id: string } }).data.id;
      expect(await actions.createChallengeAction("beto", "abc")).toMatchObject({ ok: false });

      // ana cannot answer her own challenge; carla cannot cancel it.
      expect(await actions.respondChallengeAction(id, "accept")).toEqual({ ok: false, error: "Ese reto ya no está disponible." });
      session.user = asUser(u.c, "carla");
      expect(await actions.cancelChallengeAction(id)).toEqual({ ok: false, error: "Ese reto ya no está disponible." });

      session.user = asUser(u.b, "beto");
      expect(await actions.respondChallengeAction(id, "maybe")).toMatchObject({ ok: false });
      expect(await actions.respondChallengeAction(id, "accept")).toMatchObject({ ok: true });
      expect(await actions.cancelChallengeAction(id)).toMatchObject({ ok: true });
      expect((await challengeRow(id)).status).toBe("cancelled");
    });
  });
});
