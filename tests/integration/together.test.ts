/**
 * "Entrenar juntos" session invites against a real Postgres (runs only with
 * TEST_DATABASE_URL; the database is wiped): send / accept / decline / cancel with their
 * notifications, friend-only and block rules, schedule and anti-spam caps, cleanup when a
 * pair stops being friends, the invite views (no internal ids), "días en común", and that
 * the server actions authorize ids against the session user. No network calls.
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

describe.skipIf(!TEST_URL)("train together: session invites (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let friends: typeof import("@/server/social/friends");
  let privacy: typeof import("@/server/social/privacy");
  let notifications: typeof import("@/server/social/notifications");
  let invites: typeof import("@/server/together/invites");
  let commonDays: typeof import("@/server/together/commonDays");
  let actions: typeof import("@/app/juntos/actions");
  let addDays: typeof import("@/domain/dates").addDays;
  let formatShortDate: typeof import("@/domain/dates").formatShortDate;

  // ana (A), beto (B), carla (C), dani (D). A and B get routines; C and D have none.
  const u = { a: "", b: "", c: "", d: "" };
  let todayStr = "";
  const day = (offset: number) => addDays(todayStr, offset);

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

  /** Inserts an invite row directly (history, caps and stale rows the API cannot create). */
  async function insertInvite(values: {
    inviterId: string;
    inviteeId: string;
    sessionDate: string;
    sessionTime?: string;
    status?: "pending" | "accepted" | "declined" | "cancelled";
    createdAt?: Date;
    duoAwardedAt?: Date | null;
  }): Promise<string> {
    const [row] = await db
      .insert(schema.trainingInvites)
      .values({
        sessionTime: "18:00",
        respondedAt: values.status === "accepted" ? new Date(Date.now() - 86_400_000 * 3) : null,
        ...values,
      })
      .returning({ id: schema.trainingInvites.id });
    return row!.id;
  }

  async function inviteRow(id: string) {
    const [row] = await db.select().from(schema.trainingInvites).where(eq(schema.trainingInvites.id, id));
    return row!;
  }

  /** The user's notification views without the friend-request ones befriend() creates. */
  async function togetherNotes(userId: string) {
    return (await notifications.listNotifications(userId)).filter((n) => !n.type.startsWith("friend_"));
  }

  async function notificationsOf(userId: string) {
    return db.select().from(schema.notifications).where(eq(schema.notifications.userId, userId));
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
    invites = await import("@/server/together/invites");
    commonDays = await import("@/server/together/commonDays");
    actions = await import("@/app/juntos/actions");
    ({ addDays, formatShortDate } = await import("@/domain/dates"));
    todayStr = (await import("@/server/clock")).today();

    u.a = await createTestUser("ana@example.com", "ana");
    u.b = await createTestUser("beto@example.com", "beto");
    u.c = await createTestUser("carla@example.com", "carla");
    u.d = await createTestUser("dani@example.com", "dani");

    const exercises = await import("@/server/exercises/service");
    const routines = await import("@/server/routines/service");
    const [bench] = await exercises.findExercises(u.a, "press de banca");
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
  });

  beforeEach(async () => {
    session.user = null;
    invites.inviteRateLimiter.reset();
    await db.execute(
      sql`truncate table training_invites, consistency_challenges, notifications, friendships, user_blocks, user_privacy, achievements`,
    );
  });

  afterAll(async () => {
    await closeDb?.();
  });

  // -------------------------------------------------------------------------
  describe("lifecycle and notifications", () => {
    it("send → accept notifies the inviter and marks the invite notification read", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const date = day(1);
      const { id } = await invites.sendTrainingInvite(u.a, "beto", { date, time: "18:30", note: "  Pierna  " });

      expect(await togetherNotes(u.b)).toMatchObject([
        { type: "session_invite", read: false, href: "/juntos#sesiones", text: `ana te invita a entrenar el ${formatShortDate(date)} a las 18:30.` },
      ]);
      const forB = await invites.listTrainingInvites(u.b);
      expect(forB.received).toEqual([
        { id, person: { username: "ana", name: "ana", image: null }, date, time: "18:30", note: "Pierna", state: "pending", direction: "in", bonus: null },
      ]);
      expect((await invites.listTrainingInvites(u.a)).sent).toMatchObject([{ id, direction: "out", state: "pending" }]);

      // Only the invitee can answer.
      await expect(invites.respondTrainingInvite(u.a, id, "accept")).rejects.toThrow(/ya no está disponible/);
      await expect(invites.respondTrainingInvite(u.c, id, "accept")).rejects.toThrow(/ya no está disponible/);
      await invites.respondTrainingInvite(u.b, id, "accept");
      await expect(invites.respondTrainingInvite(u.b, id, "accept")).rejects.toThrow(/ya no está disponible/);

      const row = await inviteRow(id);
      expect(row.status).toBe("accepted");
      expect(row.respondedAt).not.toBeNull();
      expect(await togetherNotes(u.b)).toMatchObject([
        { type: "session_invite", read: true, text: `ana te invitó a entrenar el ${formatShortDate(date)}.` },
      ]);
      expect(await togetherNotes(u.a)).toMatchObject([
        { type: "session_accepted", read: false, href: "/juntos#sesiones", text: `beto se apunta a entrenar contigo el ${formatShortDate(date)} a las 18:30.` },
      ]);
      expect((await invites.listTrainingInvites(u.a)).upcoming).toMatchObject([{ id, state: "accepted", direction: "out" }]);
      expect((await invites.listTrainingInvites(u.b)).upcoming).toMatchObject([{ id, state: "accepted", direction: "in" }]);
    });

    it("decline notifies nobody, and the same date cannot be re-sent", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const { id } = await invites.sendTrainingInvite(u.a, "beto", { date: day(2), time: "07:00" });
      await invites.respondTrainingInvite(u.b, id, "decline");

      expect((await inviteRow(id)).status).toBe("declined");
      expect((await notificationsOf(u.a)).filter((n) => n.type.startsWith("session_"))).toEqual([]);
      expect(await togetherNotes(u.b)).toMatchObject([{ type: "session_invite", read: true }]);
      expect(await invites.listTrainingInvites(u.a)).toMatchObject({ sent: [], upcoming: [] });

      await expect(invites.sendTrainingInvite(u.a, "beto", { date: day(2), time: "19:00" })).rejects.toThrow(
        /Ya rechazó una invitación para ese día/,
      );
      await expect(invites.sendTrainingInvite(u.a, "beto", { date: day(3), time: "19:00" })).resolves.toMatchObject({ id: expect.any(String) });
    });

    it("cancelling a pending invite deletes its notification", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await befriend(u.a, "ana", u.c, "carla");
      const { id } = await invites.sendTrainingInvite(u.a, "beto", { date: day(1), time: "18:00" });
      await expect(invites.cancelTrainingInvite(u.c, id)).rejects.toThrow(/ya no está disponible/);
      await invites.cancelTrainingInvite(u.a, id);

      const row = await inviteRow(id);
      expect(row).toMatchObject({ status: "cancelled", cancelledById: u.a });
      expect((await notificationsOf(u.b)).filter((n) => n.type === "session_invite")).toEqual([]);
      expect((await notificationsOf(u.b)).filter((n) => n.type === "session_cancelled")).toEqual([]);
      await expect(invites.cancelTrainingInvite(u.a, id)).rejects.toThrow(/ya no está disponible/);
    });

    it("cancelling an accepted invite replaces session_accepted with session_cancelled", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const date = day(1);
      const { id } = await invites.sendTrainingInvite(u.a, "beto", { date, time: "18:00" });
      await invites.respondTrainingInvite(u.b, id, "accept");
      // The invitee can cancel too.
      await invites.cancelTrainingInvite(u.b, id);

      expect(await inviteRow(id)).toMatchObject({ status: "cancelled", cancelledById: u.b });
      expect((await notificationsOf(u.a)).filter((n) => n.type === "session_accepted")).toEqual([]);
      expect(await togetherNotes(u.a)).toMatchObject([
        { type: "session_cancelled", text: `beto canceló el entreno del ${formatShortDate(date)}.`, href: "/juntos#sesiones" },
      ]);
      expect((await invites.listTrainingInvites(u.a)).upcoming).toEqual([]);
    });

    it("a past date cannot be accepted or cancelled", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const id = await insertInvite({ inviterId: u.a, inviteeId: u.b, sessionDate: day(-1) });
      await expect(invites.respondTrainingInvite(u.b, id, "accept")).rejects.toThrow(/ya no está disponible/);
      await expect(invites.cancelTrainingInvite(u.a, id)).rejects.toThrow(/ya no está disponible/);
      // Expired invites stay visible to the inviter for a week, never as actionable for the invitee.
      expect((await invites.listTrainingInvites(u.a)).sent).toMatchObject([{ id, state: "expired" }]);
      expect((await invites.listTrainingInvites(u.b)).received).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe("who can be invited", () => {
    it("only friends; whoever blocked the actor is not found", async () => {
      await expect(invites.sendTrainingInvite(u.a, "carla", { date: day(1), time: "18:00" })).rejects.toThrow(/Solo puedes invitar a tus amigos/);
      await expect(invites.sendTrainingInvite(u.a, "ana", { date: day(1), time: "18:00" })).rejects.toThrow(/Solo puedes invitar a tus amigos/);
      await expect(invites.sendTrainingInvite(u.a, "nadie_aqui", { date: day(1), time: "18:00" })).rejects.toThrow(/No encontré a esa persona/);

      await befriend(u.a, "ana", u.b, "beto");
      await friends.blockUser(u.b, "ana");
      await expect(invites.sendTrainingInvite(u.a, "beto", { date: day(1), time: "18:00" })).rejects.toThrow(/No encontré a esa persona/);
      const all = await db.select().from(schema.trainingInvites);
      expect(all).toEqual([]);
    });

    it("refuses a stale invite once the pair is no longer friends", async () => {
      // A pending row that survived without a friendship (e.g. inserted before a cleanup existed).
      const id = await insertInvite({ inviterId: u.a, inviteeId: u.c, sessionDate: day(1) });
      await expect(invites.respondTrainingInvite(u.c, id, "accept")).rejects.toThrow(/ya no está disponible/);
      expect((await inviteRow(id)).status).toBe("pending");
      expect(await invites.listTrainingInvites(u.c)).toEqual({ received: [], upcoming: [], sent: [], recent: [] });
    });
  });

  // -------------------------------------------------------------------------
  describe("schedule and caps", () => {
    it("validates date, time and note", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const send = (date: string, time: string, note?: string) => invites.sendTrainingInvite(u.a, "beto", { date, time, note });
      await expect(send(day(-1), "18:00")).rejects.toThrow(/Esa hora ya pasó/);
      await expect(send(day(15), "18:00")).rejects.toThrow(/hasta 14 días/);
      await expect(send("2026-02-30", "18:00")).rejects.toThrow(/Fecha u hora no válidas/);
      await expect(send(day(1), "24:00")).rejects.toThrow(/Fecha u hora no válidas/);
      await expect(send(day(1), "18:00", "x".repeat(141))).rejects.toThrow();
      await expect(send(day(14), "18:00")).resolves.toMatchObject({ id: expect.any(String) });
    });

    it("one live session per pair and date, from either side", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await invites.sendTrainingInvite(u.a, "beto", { date: day(1), time: "18:00" });
      await expect(invites.sendTrainingInvite(u.a, "beto", { date: day(1), time: "20:00" })).rejects.toThrow(/Ya hay una sesión/);
      await expect(invites.sendTrainingInvite(u.b, "ana", { date: day(1), time: "09:00" })).rejects.toThrow(/Ya hay una sesión/);
    });

    it("at most 3 invites to the same person in 24 hours (send → cancel loops)", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      for (let i = 0; i < 3; i++) {
        const { id } = await invites.sendTrainingInvite(u.a, "beto", { date: day(1), time: "18:00" });
        await invites.cancelTrainingInvite(u.a, id);
      }
      await expect(invites.sendTrainingInvite(u.a, "beto", { date: day(1), time: "18:00" })).rejects.toThrow(/varias veces/);
    });

    it("at most 3 live sessions per pair", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const old = new Date(Date.now() - 3 * 86_400_000);
      for (const offset of [1, 2, 3]) await insertInvite({ inviterId: u.b, inviteeId: u.a, sessionDate: day(offset), createdAt: old });
      await expect(invites.sendTrainingInvite(u.a, "beto", { date: day(4), time: "18:00" })).rejects.toThrow(/varias sesiones pendientes/);
    });

    it("caps pending invites sent and invites created per day", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await befriend(u.a, "ana", u.c, "carla");
      const old = new Date(Date.now() - 3 * 86_400_000);
      for (let i = 1; i <= invites.MAX_PENDING_INVITES_SENT; i++) {
        await insertInvite({ inviterId: u.a, inviteeId: i % 2 ? u.b : u.d, sessionDate: day(i), createdAt: old });
      }
      await expect(invites.sendTrainingInvite(u.a, "carla", { date: day(1), time: "18:00" })).rejects.toThrow(/demasiadas invitaciones pendientes/);

      await db.delete(schema.trainingInvites);
      for (let i = 0; i < invites.MAX_INVITES_PER_DAY; i++) {
        await insertInvite({ inviterId: u.a, inviteeId: u.d, sessionDate: day(1 + (i % 14)), status: "cancelled" });
      }
      await expect(invites.sendTrainingInvite(u.a, "carla", { date: day(1), time: "18:00" })).rejects.toThrow(/muchas invitaciones hoy/);
    });

    it("rate-limits bursts", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      for (let i = 0; i < 10; i++) await expect(invites.sendTrainingInvite(u.a, "beto", { date: "bad", time: "18:00" })).rejects.toThrow(/no válidas/);
      await expect(invites.sendTrainingInvite(u.a, "beto", { date: day(1), time: "18:00" })).rejects.toThrow(/Vas muy rápido/);
    });
  });

  // -------------------------------------------------------------------------
  describe("when a pair stops being friends", () => {
    async function seedLiveRows() {
      await befriend(u.a, "ana", u.b, "beto");
      const { id: pending } = await invites.sendTrainingInvite(u.a, "beto", { date: day(1), time: "18:00" });
      const { id: accepted } = await invites.sendTrainingInvite(u.b, "ana", { date: day(2), time: "18:00" });
      await invites.respondTrainingInvite(u.a, accepted, "accept");
      const past = await insertInvite({ inviterId: u.a, inviteeId: u.b, sessionDate: day(-2), status: "accepted" });
      const [challenge] = await db
        .insert(schema.consistencyChallenges)
        .values({ creatorId: u.b, opponentId: u.a, weeks: 2, creatorTarget: 3 })
        .returning({ id: schema.consistencyChallenges.id });
      await notifications.createNotification(db, { userId: u.a, type: "challenge_invite", actorUserId: u.b, entityId: challenge!.id });
      return { pending, accepted, past, challenge: challenge!.id };
    }

    const TOGETHER_TYPES = ["session_invite", "session_accepted", "session_cancelled", "challenge_invite", "challenge_accepted"];

    it("removeFriend cancels live invites and challenges and deletes their notifications", async () => {
      const rows = await seedLiveRows();
      expect(await notifications.listNotifications(u.a)).toEqual(
        expect.arrayContaining([expect.objectContaining({ type: "challenge_invite", text: "beto te reta a cumplir tu plan 2 semanas seguidas.", href: "/juntos#retos" })]),
      );
      await friends.removeFriend(u.a, "beto");

      expect(await inviteRow(rows.pending)).toMatchObject({ status: "cancelled", cancelledById: u.a });
      expect(await inviteRow(rows.accepted)).toMatchObject({ status: "cancelled", cancelledById: u.a });
      // History is kept (and hidden by the friend filter).
      expect((await inviteRow(rows.past)).status).toBe("accepted");
      const [challenge] = await db.select().from(schema.consistencyChallenges).where(eq(schema.consistencyChallenges.id, rows.challenge));
      expect(challenge).toMatchObject({ status: "cancelled", cancelledById: u.a });
      expect(challenge!.endedAt).not.toBeNull();
      for (const id of [u.a, u.b]) {
        expect((await notificationsOf(id)).filter((n) => TOGETHER_TYPES.includes(n.type))).toEqual([]);
      }
      expect(await invites.listTrainingInvites(u.a)).toEqual({ received: [], upcoming: [], sent: [], recent: [] });
      expect(await invites.getUpcomingTogether(u.b)).toEqual([]);
    });

    it("removeFriend between non-friends changes nothing", async () => {
      const id = await insertInvite({ inviterId: u.a, inviteeId: u.c, sessionDate: day(1) });
      await expect(friends.removeFriend(u.a, "carla")).rejects.toThrow();
      expect(await inviteRow(id)).toMatchObject({ status: "pending", cancelledById: null });
    });

    it("blockUser cancels live rows without recording who blocked", async () => {
      const rows = await seedLiveRows();
      await friends.blockUser(u.b, "ana");
      expect(await inviteRow(rows.pending)).toMatchObject({ status: "cancelled", cancelledById: null });
      expect(await inviteRow(rows.accepted)).toMatchObject({ status: "cancelled", cancelledById: null });
      const [challenge] = await db.select().from(schema.consistencyChallenges).where(eq(schema.consistencyChallenges.id, rows.challenge));
      expect(challenge).toMatchObject({ status: "cancelled", cancelledById: null });
      expect(
        await db
          .select()
          .from(schema.notifications)
          .where(and(eq(schema.notifications.userId, u.a), eq(schema.notifications.actorUserId, u.b))),
      ).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe("views", () => {
    it("recent sessions show the viewer's own duo bonus; payloads carry no internal ids", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      const yesterday = day(-1);
      const duo = await insertInvite({ inviterId: u.a, inviteeId: u.b, sessionDate: yesterday, status: "accepted", duoAwardedAt: new Date() });
      const plain = await insertInvite({ inviterId: u.b, inviteeId: u.a, sessionDate: day(-3), status: "accepted" });
      await insertInvite({ inviterId: u.a, inviteeId: u.b, sessionDate: day(-9), status: "accepted" });
      await db.insert(schema.achievements).values({ userId: u.a, code: `duo:${yesterday}`, title: "Entreno en dúo", xp: 30 });

      const forA = await invites.listTrainingInvites(u.a);
      expect(forA.recent).toMatchObject([
        { id: duo, state: "past", bonus: "awarded" },
        { id: plain, state: "past", bonus: null },
      ]);
      expect((await invites.listTrainingInvites(u.b)).recent).toMatchObject([{ id: duo, bonus: "none" }, { id: plain }]);

      const keys = allKeys(forA);
      expect(keys.has("userId")).toBe(false);
      expect(JSON.stringify(forA)).not.toContain(u.b);
      expect(JSON.stringify(forA)).not.toContain(u.a);
    });

    it("getUpcomingTogether lists today's and tomorrow's accepted sessions with HH:MM", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await befriend(u.a, "ana", u.c, "carla");
      await insertInvite({ inviterId: u.a, inviteeId: u.b, sessionDate: day(0), sessionTime: "07:15", status: "accepted" });
      await insertInvite({ inviterId: u.c, inviteeId: u.a, sessionDate: day(1), sessionTime: "19:00", status: "accepted" });
      await insertInvite({ inviterId: u.a, inviteeId: u.b, sessionDate: day(2), status: "accepted" });
      await insertInvite({ inviterId: u.a, inviteeId: u.c, sessionDate: day(0), status: "pending" });
      // Not a friend: never listed.
      await insertInvite({ inviterId: u.a, inviteeId: u.d, sessionDate: day(1), status: "accepted" });

      const upcoming = await invites.getUpcomingTogether(u.a);
      expect(upcoming).toEqual([
        { person: { username: "beto", name: "beto", image: null }, date: day(0), time: "07:15" },
        { person: { username: "carla", name: "carla", image: null }, date: day(1), time: "19:00" },
      ]);
      expect(allKeys(upcoming).has("userId")).toBe(false);
    });

    it("getCommonDays shares weekdays only when the friend shares their routine", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      await befriend(u.a, "ana", u.c, "carla");
      const result = await commonDays.getCommonDays(u.a, "beto");
      expect(result.reason).toBe("ok");
      expect(result.days).toEqual([3, 5]);
      expect(result.suggestions.length).toBeGreaterThan(0);
      for (const date of result.suggestions) {
        expect(date >= todayStr && date <= day(14)).toBe(true);
        expect([3, 5]).toContain(((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1);
      }

      await privacy.updatePrivacySettings(u.b, { shareRoutine: false });
      expect(await commonDays.getCommonDays(u.a, "beto")).toEqual({ days: [], suggestions: [], reason: "no_shared_routine" });
      expect(await commonDays.getCommonDays(u.a, "carla")).toMatchObject({ reason: "no_shared_routine" });
      expect(await commonDays.getCommonDays(u.c, "ana")).toMatchObject({ reason: "no_routine" });
      expect(await commonDays.getCommonDays(u.a, "dani")).toMatchObject({ reason: "no_shared_routine" });
      await friends.blockUser(u.d, "ana");
      await expect(commonDays.getCommonDays(u.a, "dani")).rejects.toThrow(/No encontré a esa persona/);
    });
  });

  // -------------------------------------------------------------------------
  describe("server actions", () => {
    it("act as the session user and authorize invite ids", async () => {
      await befriend(u.a, "ana", u.b, "beto");
      session.user = asUser(u.a, "ana");
      const sent = await actions.sendTrainingInviteAction("beto", day(1), "18:00", "");
      expect(sent).toMatchObject({ ok: true, data: { id: expect.any(String) } });
      if (!sent.ok) return;
      expect(await actions.sendTrainingInviteAction("carla", day(1), "18:00", "")).toMatchObject({ ok: false, error: expect.stringMatching(/amigos/) });

      // ana cannot answer her own invite, and carla cannot touch it.
      expect(await actions.respondTrainingInviteAction(sent.data.id, "accept")).toMatchObject({ ok: false });
      session.user = asUser(u.c, "carla");
      expect(await actions.cancelTrainingInviteAction(sent.data.id)).toMatchObject({ ok: false });

      session.user = asUser(u.b, "beto");
      expect(await actions.respondTrainingInviteAction(sent.data.id, "maybe")).toMatchObject({ ok: false });
      expect(await actions.respondTrainingInviteAction("not-a-uuid", "accept")).toMatchObject({ ok: false });
      expect(await actions.respondTrainingInviteAction(sent.data.id, "accept")).toEqual({ ok: true, data: undefined });
      expect(await actions.cancelTrainingInviteAction(sent.data.id)).toEqual({ ok: true, data: undefined });
      expect((await inviteRow(sent.data.id)).cancelledById).toBe(u.b);
    });
  });
});
