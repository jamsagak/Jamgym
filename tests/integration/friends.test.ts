/**
 * Friends phase 1 against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped): usernames, the request lifecycle, blocking, search exclusions,
 * privacy enforcement in the server layer, copying a friend's routine, notifications,
 * "amigos que entrenan hoy", and that every new server action authorizes the ids it
 * receives against the session user. No network calls.
 */
import { sql } from "drizzle-orm";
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

describe.skipIf(!TEST_URL)("friends (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let friends: typeof import("@/server/social/friends");
  let usernames: typeof import("@/server/social/usernames");
  let privacy: typeof import("@/server/social/privacy");
  let profile: typeof import("@/server/social/profile");
  let copy: typeof import("@/server/social/copyRoutine");
  let notifications: typeof import("@/server/social/notifications");
  let activity: typeof import("@/server/social/activity");
  let access: typeof import("@/server/social/access");
  let routines: typeof import("@/server/routines/service");
  let actions: typeof import("@/app/amigos/actions");
  let appActions: typeof import("@/app/actions");

  // ana (A) has data; beto (B), carla (C), dani (D), eva (E) start empty.
  const u = { a: "", b: "", c: "", d: "", e: "" };
  const ids: Record<string, string> = {};
  const SECRET = {
    injuries: "Lesión privada de rodilla",
    chat: "Mensaje privado al coach",
    notes: "Notas privadas del coach",
  };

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

  async function resetSocial() {
    await db.execute(sql`truncate table notifications, friendships, user_blocks, user_privacy`);
  }

  async function befriend(x: string, y: string, yUsername: string, xUsername: string) {
    await friends.sendFriendRequest(x, yUsername);
    const result = await friends.sendFriendRequest(y, xUsername);
    expect(result).toBe("accepted");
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
    usernames = await import("@/server/social/usernames");
    privacy = await import("@/server/social/privacy");
    profile = await import("@/server/social/profile");
    copy = await import("@/server/social/copyRoutine");
    notifications = await import("@/server/social/notifications");
    activity = await import("@/server/social/activity");
    access = await import("@/server/social/access");
    routines = await import("@/server/routines/service");
    actions = await import("@/app/amigos/actions");
    appActions = await import("@/app/actions");

    u.a = await createTestUser("friend.a@example.com", "ana");
    u.b = await createTestUser("friend.b@example.com", "beto");
    u.c = await createTestUser("friend.c@example.com", "carla");
    u.d = await createTestUser("friend.d@example.com", "dani");
    u.e = await createTestUser("friend.e@example.com", "eva");

    // A: sensitive profile, a custom exercise with a guide, a routine, workouts, a weigh-in, chat and watch data.
    const exercises = await import("@/server/exercises/service");
    const athlete = await import("@/server/athlete/service");
    const workouts = await import("@/server/workouts/service");
    const body = await import("@/server/body/service");
    const chat = await import("@/server/coach/chatRepository");
    await athlete.updateProfile(u.a, {
      name: "Ana",
      injuries: SECRET.injuries,
      bodyFatPct: 23.5,
      sex: "female",
      birthYear: 1991,
      coachNotes: SECRET.notes,
    });
    const [bench] = await exercises.findExercises(u.a, "press de banca");
    ids.bench = bench!.id;
    const custom = await exercises.createExercise(
      u.a,
      {
        name: "Remo invertido de Ana",
        type: "strength",
        muscleGroup: "back",
        instructions: ["Cuélgate de la barra con el cuerpo recto.", "Tira del pecho hacia la barra."],
        tips: ["Aprieta los glúteos."],
      },
      "manual",
    );
    ids.custom = custom.exercise.id;
    await routines.createRoutine(u.a, {
      name: "Rutina de Ana",
      days: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        dayOfWeek,
        title: `Día ${dayOfWeek}`,
        exercises: [
          { exerciseId: ids.bench!, sets: 4, repMin: 6, repMax: 8 },
          { exerciseId: ids.custom!, sets: 3, repMin: 10, repMax: 12 },
        ],
      })),
    });
    // A baseline bench two days earlier: the first log of an exercise is never a record.
    const { addDays } = await import("@/domain/dates");
    await workouts.logWorkout(u.a, {
      performedOn: addDays((await import("@/server/clock")).today(), -2),
      title: "Base",
      strength: [{ exerciseId: ids.bench!, sets: [{ weightKg: 45, reps: 8 }] }],
    });
    await workouts.logWorkout(u.a, {
      title: "Empuje",
      strength: [
        { exerciseId: ids.bench!, sets: [{ weightKg: 47.5, reps: 8 }] },
        { exerciseId: ids.custom!, sets: [{ weightKg: 12, reps: 10 }] },
      ],
    });
    await body.logBodyWeight(u.a, { weightKg: 61.2 });
    await chat.saveChatMessage(u.a, "user", SECRET.chat);
    const { today } = await import("@/server/clock");
    await db.insert(schema.dailyMetrics).values({ userId: u.a, date: today(), steps: 9000, restingHr: 52, sleepMinutes: 431 });
  });

  beforeEach(async () => {
    session.user = null;
    friends.searchRateLimiter.reset();
    await resetSocial();
  });

  afterAll(async () => {
    await closeDb?.();
  });

  // -------------------------------------------------------------------------
  describe("usernames", () => {
    it("generates a username from the display name for users without one", async () => {
      const id = await createTestUser("nameless@example.com");
      await db.update(schema.users).set({ name: "José Pérez" }).where(sql`${schema.users.id} = ${id}`);
      const [row] = await db.select().from(schema.users).where(sql`${schema.users.id} = ${id}`);
      expect(await usernames.ensureUsername(row!)).toBe("joseperez");
      // A second person with the same name gets a numbered variant.
      const other = await createTestUser("nameless2@example.com");
      await db.update(schema.users).set({ name: "Jose Perez" }).where(sql`${schema.users.id} = ${other}`);
      const [row2] = await db.select().from(schema.users).where(sql`${schema.users.id} = ${other}`);
      expect(await usernames.ensureUsername(row2!)).toBe("joseperez2");
    });

    it("is unique case-insensitively, validated, and changes are rate-limited", async () => {
      await expect(usernames.changeUsername(u.e, "ANA")).rejects.toThrow(/en uso/);
      await expect(usernames.changeUsername(u.e, "admin")).rejects.toThrow(/reservado/);
      await expect(usernames.changeUsername(u.e, "e")).rejects.toThrow(/al menos/);
      const now = new Date("2026-12-01T10:00:00Z");
      expect(await usernames.changeUsername(u.e, "Eva.Fit", now)).toBe("eva.fit");
      await expect(usernames.changeUsername(u.e, "eva_otra", new Date("2026-12-10T10:00:00Z"))).rejects.toThrow(/21 días/);
      expect(await usernames.changeUsername(u.e, "eva", new Date("2027-01-02T10:00:00Z"))).toBe("eva");
      expect(await usernames.findUserIdByUsername("EVA")).toBe(u.e);
    });
  });

  // -------------------------------------------------------------------------
  describe("request lifecycle", () => {
    it("send → accept makes a mutual friendship and notifies both ways", async () => {
      expect(await friends.sendFriendRequest(u.a, "beto")).toBe("sent");
      expect(await friends.sendFriendRequest(u.a, "BETO")).toBe("already_sent");
      expect(await access.relationBetween(u.a, u.b)).toBe("request_sent");
      expect(await access.relationBetween(u.b, u.a)).toBe("request_received");

      const { received } = await friends.listFriendRequests(u.b);
      expect(received.map((r) => r.username)).toEqual(["ana"]);
      const bNotes = await notifications.listNotifications(u.b);
      expect(bNotes).toMatchObject([{ type: "friend_request", read: false, href: "/amigos?tab=solicitudes" }]);

      await friends.acceptFriendRequest(u.b, received[0]!.requestId);
      expect(await access.relationBetween(u.a, u.b)).toBe("friends");
      expect((await friends.listFriends(u.a)).map((f) => f.username)).toEqual(["beto"]);
      expect((await friends.listFriends(u.b)).map((f) => f.username)).toEqual(["ana"]);
      expect(await friends.sendFriendRequest(u.b, "ana")).toBe("already_friends");
      // The request notification is read once answered and now leads to A's profile, not to
      // an empty Solicitudes list; A is told it was accepted.
      expect(await notifications.countUnreadNotifications(u.b)).toBe(0);
      expect(await notifications.listNotifications(u.b)).toMatchObject([
        { type: "friend_request", href: "/amigos/ana", text: "Tú y friend.a ahora son amigos." },
      ]);
      expect(await notifications.listNotifications(u.a)).toMatchObject([{ type: "friend_accepted", href: "/amigos/beto" }]);
      expect(await friends.getFriendCounts(u.a)).toEqual({ friends: 1, pendingReceived: 0 });

      await friends.removeFriend(u.a, "beto");
      expect(await access.relationBetween(u.a, u.b)).toBe("none");
      await expect(friends.removeFriend(u.a, "beto")).rejects.toThrow(/No son amigos/);
    });

    it("cannot friend yourself or unknown people", async () => {
      await expect(friends.sendFriendRequest(u.a, "ana")).rejects.toThrow(/ti mismo/);
      await expect(friends.sendFriendRequest(u.a, "nadie_existe")).rejects.toThrow(/No encontré/);
    });

    it("crossed requests accept each other", async () => {
      await friends.sendFriendRequest(u.b, "carla");
      expect(await friends.sendFriendRequest(u.c, "beto")).toBe("accepted");
      expect(await access.relationBetween(u.b, u.c)).toBe("friends");
    });

    it("decline is silent and blocks re-sending for 30 days; cancel removes the request and its notification", async () => {
      await friends.sendFriendRequest(u.c, "ana");
      const [request] = (await friends.listFriendRequests(u.a)).received;
      await friends.declineFriendRequest(u.a, request!.requestId);
      expect(await access.relationBetween(u.c, u.a)).toBe("none");
      expect((await friends.listFriendRequests(u.c)).sent).toEqual([]);
      expect(await notifications.listNotifications(u.c)).toEqual([]);
      await expect(friends.sendFriendRequest(u.c, "ana")).rejects.toThrow(/hace poco/);

      const later = new Date(Date.now() + 31 * 86_400_000);
      expect(await friends.sendFriendRequest(u.c, "ana", later)).toBe("sent");
      const [again] = (await friends.listFriendRequests(u.c)).sent;
      expect(await notifications.countUnreadNotifications(u.a)).toBe(1);
      await friends.cancelFriendRequest(u.c, again!.requestId);
      expect((await friends.listFriendRequests(u.a)).received).toEqual([]);
      expect(await notifications.countUnreadNotifications(u.a)).toBe(0);

      // The one who declined can still ask later.
      expect(await friends.sendFriendRequest(u.a, "carla")).toBe("sent");
    });

    it("blocking and unblocking does not skip the decline cooldown", async () => {
      await friends.sendFriendRequest(u.c, "ana");
      const [request] = (await friends.listFriendRequests(u.a)).received;
      await friends.declineFriendRequest(u.a, request!.requestId);
      await friends.blockUser(u.c, "ana");
      await friends.unblockUser(u.c, "ana");
      await expect(friends.sendFriendRequest(u.c, "ana")).rejects.toThrow(/hace poco/);
      expect(await notifications.listNotifications(u.a)).toEqual([]);
      // The same holds when the one who declined blocks and unblocks.
      await friends.blockUser(u.a, "carla");
      await friends.unblockUser(u.a, "carla");
      await expect(friends.sendFriendRequest(u.c, "ana")).rejects.toThrow(/hace poco/);
    });

    it("concurrent changes to a pair stay consistent (send vs cancel, send vs block)", async () => {
      for (let i = 0; i < 5; i++) {
        await resetSocial();
        await friends.sendFriendRequest(u.a, "beto");
        const [sent] = (await friends.listFriendRequests(u.a)).sent;
        // B accepts by sending back while A cancels.
        const [send, cancel] = await Promise.allSettled([
          friends.sendFriendRequest(u.b, "ana"),
          friends.cancelFriendRequest(u.a, sent!.requestId),
        ]);
        const relation = await access.relationBetween(u.a, u.b);
        const accepted = (await notifications.listNotifications(u.a)).filter((n) => n.type === "friend_accepted");
        if (send.status === "fulfilled" && send.value === "accepted") {
          expect(cancel.status).toBe("rejected");
          expect(relation).toBe("friends");
          expect(accepted).toHaveLength(1);
        } else {
          expect(cancel.status).toBe("fulfilled");
          expect(relation).not.toBe("friends");
          expect(accepted).toEqual([]);
        }

        await resetSocial();
        await Promise.allSettled([friends.sendFriendRequest(u.c, "dani"), friends.blockUser(u.d, "carla")]);
        expect(await access.relationBetween(u.d, u.c)).toBe("blocking");
        expect((await friends.listFriendRequests(u.d)).received).toEqual([]);
        expect(await notifications.listNotifications(u.d)).toEqual([]);
      }
    });

    it("request ids are authorized against the acting user", async () => {
      await friends.sendFriendRequest(u.a, "beto");
      const [request] = (await friends.listFriendRequests(u.b)).received;
      const id = request!.requestId;
      await expect(friends.acceptFriendRequest(u.c, id)).rejects.toThrow(/no encontrada/);
      await expect(friends.acceptFriendRequest(u.a, id)).rejects.toThrow(/no encontrada/);
      await expect(friends.declineFriendRequest(u.c, id)).rejects.toThrow(/no encontrada/);
      await expect(friends.cancelFriendRequest(u.b, id)).rejects.toThrow(/no encontrada/);
      await expect(friends.cancelFriendRequest(u.c, id)).rejects.toThrow(/no encontrada/);
      await expect(friends.acceptFriendRequest(u.b, "not-a-uuid")).rejects.toThrow(/no encontrada/);
      expect(await access.relationBetween(u.a, u.b)).toBe("request_sent");
    });
  });

  // -------------------------------------------------------------------------
  describe("search", () => {
    it("exact match from 3 characters, prefix from 5, never everyone", async () => {
      await createTestUser("search.m1@example.com", "maria.run");
      await createTestUser("search.m2@example.com", "mariano");
      expect(await friends.searchUsers(u.b, "an")).toEqual([]);
      expect(await friends.searchUsers(u.b, "")).toEqual([]);
      expect((await friends.searchUsers(u.b, "ana")).map((r) => r.username)).toEqual(["ana"]);
      expect((await friends.searchUsers(u.b, "@Carla")).map((r) => r.username)).toEqual(["carla"]);
      // Short prefixes do not list people.
      expect(await friends.searchUsers(u.b, "@Car")).toEqual([]);
      expect(await friends.searchUsers(u.b, "mar")).toEqual([]);
      expect(await friends.searchUsers(u.b, "mari")).toEqual([]);
      expect((await friends.searchUsers(u.b, "maria")).map((r) => r.username)).toEqual(["mariano", "maria.run"]);
      // LIKE wildcards are literal characters, and emails are never searched.
      expect(await friends.searchUsers(u.b, "a_a")).toEqual([]);
      expect(await friends.searchUsers(u.b, "%%%")).toEqual([]);
      expect(await friends.searchUsers(u.b, "friend.a@example.com")).toEqual([]);
      expect(await friends.searchUsers(u.b, "example")).toEqual([]);
      // Never yourself.
      expect(await friends.searchUsers(u.a, "ana")).toEqual([]);
    });

    it("a result that already sent you a request carries it, so it can be accepted from search", async () => {
      await friends.sendFriendRequest(u.c, "beto");
      const [request] = (await friends.listFriendRequests(u.b)).received;
      expect(await friends.searchUsers(u.b, "carla")).toMatchObject([{ username: "carla", relation: "request_received", requestId: request!.requestId }]);
      expect(await friends.searchUsers(u.c, "beto")).toMatchObject([{ username: "beto", relation: "request_sent", requestId: request!.requestId }]);
      expect(await friends.searchUsers(u.b, "dani")).toMatchObject([{ username: "dani", relation: "none", requestId: null }]);
      session.user = asUser(u.b, "beto");
      const result = await actions.searchUsersAction("carla");
      expect(result).toMatchObject({ ok: true, data: [{ username: "carla", relation: "request_received", requestId: request!.requestId }] });
      if (result.ok) expect(Object.keys(result.data[0]!).sort()).toEqual(["image", "name", "relation", "requestId", "username"]);
    });

    it("linked TNT members whose membership is not current are not listed (existing friends stay)", async () => {
      const { tntMemberLinks, tntMembershipCache } = schema;
      const snapshot = (isCurrent: boolean | undefined) => ({
        member: { id: "m-dani", code: "TNT9001", displayName: "Dani", status: isCurrent === false ? "expired" : "active" },
        homeGym: null,
        membership: { ...(isCurrent === undefined ? {} : { isCurrent }), current: null, scheduled: null },
        freeze: null,
      });
      await befriend(u.a, u.d, "dani", "ana");
      await db.insert(tntMemberLinks).values({ userId: u.d, tntMemberId: "m-dani", memberCode: "TNT9001", method: "email" });
      try {
        await db.insert(tntMembershipCache).values({ userId: u.d, tntMemberId: "m-dani", summary: snapshot(true), fetchedAt: new Date() });
        expect((await friends.searchUsers(u.b, "dani")).map((r) => r.username)).toEqual(["dani"]);
        await db.update(tntMembershipCache).set({ summary: snapshot(false) }).where(sql`${tntMembershipCache.userId} = ${u.d}`);
        expect(await friends.searchUsers(u.b, "dani")).toEqual([]);
        expect((await friends.searchUsers(u.a, "dani")).map((r) => r.username)).toEqual([]);
        expect(await access.relationBetween(u.a, u.d)).toBe("friends");
        // A cache without TNT's verdict (older contract) is not treated as lapsed.
        await db.update(tntMembershipCache).set({ summary: snapshot(undefined) }).where(sql`${tntMembershipCache.userId} = ${u.d}`);
        expect((await friends.searchUsers(u.b, "dani")).map((r) => r.username)).toEqual(["dani"]);
        // An ended link does not hide them either.
        await db.update(tntMembershipCache).set({ summary: snapshot(false) }).where(sql`${tntMembershipCache.userId} = ${u.d}`);
        await db.update(tntMemberLinks).set({ revokedAt: new Date() }).where(sql`${tntMemberLinks.userId} = ${u.d}`);
        expect((await friends.searchUsers(u.b, "dani")).map((r) => r.username)).toEqual(["dani"]);
      } finally {
        await db.execute(sql`truncate table tnt_membership_cache, tnt_member_links`);
      }
    });

    it("people who turn off 'Aparecer en la búsqueda' are not listed", async () => {
      expect((await privacy.getPrivacySettings(u.a)).discoverable).toBe(true);
      await privacy.updatePrivacySettings(u.a, { discoverable: false });
      expect(await friends.searchUsers(u.b, "ana")).toEqual([]);
      await privacy.updatePrivacySettings(u.a, { discoverable: true });
      expect((await friends.searchUsers(u.b, "ana")).map((r) => r.username)).toEqual(["ana"]);
    });

    it("hidden from search: no request by username (same answer as an unknown person), only through the invite link (SOC-01)", async () => {
      await privacy.updatePrivacySettings(u.a, { discoverable: false });
      const unknown = await friends.sendFriendRequest(u.b, "nadie_existe").catch((e: Error) => e.message);
      const hidden = await friends.sendFriendRequest(u.b, "ana").catch((e: Error) => e.message);
      expect(hidden).toBe(unknown);
      expect(await access.relationBetween(u.b, u.a)).toBe("none");
      // The server action answers the same neutral error.
      session.user = asUser(u.b, "beto");
      expect(await actions.sendFriendRequestAction("ana")).toEqual({ ok: false, error: unknown });
      // Their profile is not reachable by typing the username either, only through the link.
      expect(await profile.getFriendProfile(u.b, "ana")).toBeNull();
      expect((await profile.getFriendProfile(u.b, "ana", { viaInvite: true }))?.person.username).toBe("ana");

      // Through the personal link (token) the request works.
      const token = await usernames.getFriendInviteToken(u.a);
      expect(await actions.sendFriendRequestByInviteAction(token)).toEqual({ ok: true, data: "sent" });
      expect(await access.relationBetween(u.b, u.a)).toBe("request_sent");
      // A request already pending still answers by username (nothing new is revealed).
      expect(await friends.sendFriendRequest(u.b, "ana")).toBe("already_sent");
      // And she can still accept by sending back, or find him: he is discoverable.
      expect(await friends.sendFriendRequest(u.a, "beto")).toBe("accepted");
      expect(await friends.sendFriendRequest(u.b, "ana")).toBe("already_friends");
      expect((await profile.getFriendProfile(u.b, "ana"))?.relation).toBe("friends");
      await privacy.updatePrivacySettings(u.a, { discoverable: true });
    });

    it("hidden from search: no other action by username confirms the account exists (SEC-2)", async () => {
      const challenges = await import("@/server/together/challenges");
      const commonDays = await import("@/server/together/commonDays");
      const notFound = "No encontré a esa persona.";
      // A visible stranger still gets the specific answers.
      await expect(friends.removeFriend(u.b, "ana")).rejects.toThrow("No son amigos.");
      await expect(copy.copyFriendRoutine(u.b, "ana", "replace")).rejects.toThrow(/No puedes ver/);

      await privacy.updatePrivacySettings(u.a, { discoverable: false });
      await expect(friends.removeFriend(u.b, "ana")).rejects.toThrow(notFound);
      await expect(challenges.createChallenge(u.b, "ana", 4)).rejects.toThrow(notFound);
      await expect(commonDays.getCommonDays(u.b, "ana")).rejects.toThrow(notFound);
      await expect(copy.copyFriendRoutine(u.b, "ana", "replace")).rejects.toThrow(notFound);
      await expect(challenges.createChallenge(u.b, "nadie_existe", 4)).rejects.toThrow(notFound);
      await privacy.updatePrivacySettings(u.a, { discoverable: true });
    });

    it("a hidden person can still send requests, and the invite link refuses bad tokens and blocks", async () => {
      await privacy.updatePrivacySettings(u.a, { discoverable: false });
      // Ana (hidden) asks Carla by username: allowed, she chose to reach out.
      expect(await friends.sendFriendRequest(u.a, "carla")).toBe("sent");
      // Carla answers by username: the pending request lets her accept.
      expect(await friends.sendFriendRequest(u.c, "ana")).toBe("accepted");

      await expect(friends.sendFriendRequestByInvite(u.b, "not-a-valid-token-at-all")).rejects.toThrow(/enlace no es válido/);
      const token = await usernames.getFriendInviteToken(u.a);
      await expect(friends.sendFriendRequestByInvite(u.a, token)).rejects.toThrow(/a ti mismo/);
      await friends.blockUser(u.a, "dani");
      await expect(friends.sendFriendRequestByInvite(u.d, token)).rejects.toThrow("No encontré a esa persona.");
      await privacy.updatePrivacySettings(u.a, { discoverable: true });
    });

    it("is rate-limited per user", async () => {
      for (let i = 0; i < friends.SEARCH_LIMIT_PER_MINUTE; i++) await friends.searchUsers(u.e, "ana");
      await expect(friends.searchUsers(u.e, "ana")).rejects.toThrow(/Demasiadas búsquedas/);
      // Others are not affected; invalid queries do not count or fail.
      expect((await friends.searchUsers(u.b, "ana")).map((r) => r.username)).toEqual(["ana"]);
      expect(await friends.searchUsers(u.e, "a")).toEqual([]);
      session.user = asUser(u.e, "eva");
      expect(await actions.searchUsersAction("ana")).toMatchObject({ ok: false, error: expect.stringMatching(/Demasiadas/) });
    });

    it("reports the relation and excludes blocked people both ways", async () => {
      await friends.sendFriendRequest(u.a, "beto");
      expect(await friends.searchUsers(u.b, "ana")).toMatchObject([{ username: "ana", relation: "request_received" }]);
      await friends.blockUser(u.d, "ana");
      expect(await friends.searchUsers(u.a, "dani")).toEqual([]);
      expect(await friends.searchUsers(u.d, "ana")).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe("blocking", () => {
    it("removes the friendship, requests and notifications; the blocked person can't find, request or see", async () => {
      await befriend(u.a, u.d, "dani", "ana");
      await friends.sendFriendRequest(u.d, "beto");
      await friends.blockUser(u.d, "ana");

      expect(await access.relationBetween(u.a, u.d)).toBe("blocked_by");
      expect(await access.relationBetween(u.d, u.a)).toBe("blocking");
      expect(await friends.listFriends(u.a)).toEqual([]);
      expect(await notifications.listNotifications(u.a)).toEqual([]);
      expect(await notifications.listNotifications(u.d)).toEqual([]);
      await expect(friends.sendFriendRequest(u.a, "dani")).rejects.toThrow(/No encontré/);
      await expect(friends.sendFriendRequest(u.d, "ana")).rejects.toThrow(/Desbloquéala/);
      expect(await profile.getFriendProfile(u.a, "dani")).toBeNull();
      expect(await profile.getFriendAchievementLog(u.a, "dani")).toBeNull();
      // The blocker sees only the basic card (to unblock).
      const view = await profile.getFriendProfile(u.d, "ana");
      expect(view).toMatchObject({ relation: "blocking", stats: null, routine: null, achievements: null, workouts: null });
      expect((await friends.listBlockedUsers(u.d)).map((p) => p.username)).toEqual(["ana"]);
      // Other relations of the blocker are untouched.
      expect(await access.relationBetween(u.d, u.b)).toBe("request_sent");

      await friends.unblockUser(u.d, "ana");
      expect(await access.relationBetween(u.a, u.d)).toBe("none");
      expect(await friends.sendFriendRequest(u.a, "dani")).toBe("sent");
    });

    it("someone who blocked you looks exactly like someone who does not exist", async () => {
      await befriend(u.a, u.d, "dani", "ana");
      await friends.blockUser(u.d, "ana");
      // Same answers for "dani" (blocked A) and an unknown username.
      for (const username of ["dani", "nadie_existe"]) {
        await expect(friends.removeFriend(u.a, username)).rejects.toThrow(/No encontré/);
        await expect(friends.sendFriendRequest(u.a, username)).rejects.toThrow(/No encontré/);
        await expect(friends.blockUser(u.a, username)).resolves.toBeUndefined();
        await expect(friends.unblockUser(u.a, username)).resolves.toBeUndefined();
      }
      // Same answers either way; the loop unblocked again, so nothing is left in A's list.
      expect(await friends.listBlockedUsers(u.a)).toEqual([]);
      await expect(friends.blockUser(u.a, "ana")).rejects.toThrow(/ti mismo/);
    });

    it("your block on someone who blocked you first still holds after they unblock", async () => {
      await befriend(u.a, u.d, "dani", "ana");
      await friends.blockUser(u.d, "ana");
      await friends.blockUser(u.a, "dani");
      expect((await friends.listBlockedUsers(u.a)).map((p) => p.username)).toEqual(["dani"]);
      // Being blocked still wins while both blocks exist.
      expect(await access.relationBetween(u.a, u.d)).toBe("blocked_by");
      expect(await access.relationBetween(u.d, u.a)).toBe("blocked_by");

      await friends.unblockUser(u.d, "ana");
      expect(await access.relationBetween(u.a, u.d)).toBe("blocking");
      expect(await access.relationBetween(u.d, u.a)).toBe("blocked_by");
      await expect(friends.sendFriendRequest(u.d, "ana")).rejects.toThrow(/No encontré/);
      expect((await friends.searchUsers(u.d, "ana")).map((r) => r.username)).toEqual([]);
    });

    it("a friendship or request left next to a block is never treated as a relation", async () => {
      // Simulates rows that survived a block (e.g. written by an older version during a race).
      await db.insert(schema.friendships).values([
        { requesterId: u.a, addresseeId: u.b, status: "accepted" },
        { requesterId: u.c, addresseeId: u.b, status: "pending" },
      ]);
      await db.insert(schema.userBlocks).values([
        { blockerId: u.a, blockedId: u.b },
        { blockerId: u.b, blockedId: u.c },
      ]);
      expect(await access.listFriendIds(u.b)).toEqual([]);
      expect(await friends.listFriends(u.b)).toEqual([]);
      expect(await activity.getFriendsTrainingToday(u.b)).toEqual([]);
      expect(await friends.getFriendCounts(u.b)).toEqual({ friends: 0, pendingReceived: 0 });
      const athlete = await import("@/server/athlete/service");
      expect((await athlete.getAthleteSummary(u.b)).friendsCount).toBe(0);
      expect(await friends.listFriendRequests(u.b)).toEqual({ received: [], sent: [] });
      expect((await friends.listFriendRequests(u.c)).sent).toEqual([]);
      const [row] = await db.select().from(schema.friendships).where(sql`${schema.friendships.requesterId} = ${u.c}`);
      await expect(friends.acceptFriendRequest(u.b, row!.id)).rejects.toThrow(/no encontrada/);
      expect(await access.relationBetween(u.c, u.b)).toBe("blocked_by");
    });
  });

  // -------------------------------------------------------------------------
  describe("privacy enforcement (server layer)", () => {
    const leaks = (value: unknown) => {
      const json = JSON.stringify(value);
      const keys = ["injuries", "bodyFatPct", "sex", "birthYear", "heightCm", "coachNotes", "sleepMinutes", "restingHr", "steps", "email"];
      return [SECRET.injuries, SECRET.chat, SECRET.notes, "female", ...keys.map((k) => `"${k}"`)].filter((s) => json.includes(s));
    };

    it("a friend sees activity by default, never sensitive data, and body weight only with the opt-in", async () => {
      await befriend(u.a, u.b, "beto", "ana");
      const view = (await profile.getFriendProfile(u.b, "ana"))!;
      expect(view.relation).toBe("friends");
      expect(view.stats?.level.xp).toBeGreaterThan(0);
      expect(view.routine?.days).toHaveLength(7);
      expect(view.routine?.days[0]!.exercises).toEqual([
        { name: "Press de banca", sets: 4, repMin: 6, repMax: 8, custom: false },
        { name: "Remo invertido de Ana", sets: 3, repMin: 10, repMax: 12, custom: true },
      ]);
      expect(view.workouts?.recent).toMatchObject([{ title: "Empuje", exercises: 2 }, { title: "Base", exercises: 1 }]);
      expect(view.workouts?.recent[0]!.prs).toBeGreaterThan(0);
      expect(view.workouts?.topPrs[0]).toEqual({ exerciseName: "Press de banca", weightKg: 47.5 });
      expect(view.achievements?.total).toBeGreaterThan(0);
      expect(view.bodyWeight).toBeNull();
      expect(leaks(view)).toEqual([]);
      expect(JSON.stringify(view)).not.toContain("61.2");

      await expect(privacy.updatePrivacySettings(u.a, { shareBodyWeight: true })).rejects.toThrow(/confirmar/);
      await privacy.updatePrivacySettings(u.a, { shareBodyWeight: true, confirmBodyShare: true });
      const withBody = (await profile.getFriendProfile(u.b, "ana"))!;
      expect(withBody.bodyWeight?.points.map((p) => p.weightKg)).toEqual([61.2]);
      expect(leaks(withBody)).toEqual([]);
    });

    it("each toggle hides its section; 'nobody' hides all activity", async () => {
      await befriend(u.a, u.b, "beto", "ana");
      await privacy.updatePrivacySettings(u.a, { shareWorkouts: false, shareRoutine: false });
      const partial = (await profile.getFriendProfile(u.b, "ana"))!;
      expect(partial.workouts).toBeNull();
      expect(partial.routine).toBeNull();
      expect(partial.achievements).not.toBeNull();
      // Record achievements reveal lifts: they follow the workouts toggle.
      expect(partial.achievements!.recent.some((a) => a.code.startsWith("pr_"))).toBe(false);
      const log = await profile.getFriendAchievementLog(u.b, "ana");
      expect(log!.log.months.flatMap((m) => m.items).some((a) => a.code.startsWith("pr_"))).toBe(false);

      await privacy.updatePrivacySettings(u.a, { activityVisibility: "nobody" });
      const hidden = (await profile.getFriendProfile(u.b, "ana"))!;
      expect(hidden).toMatchObject({ stats: null, achievements: null, workouts: null, routine: null, bodyWeight: null });
      expect(hidden.access.privateActivity).toBe(true);
      expect(await profile.getFriendAchievementLog(u.b, "ana")).toBeNull();
    });

    it("a non-friend sees only name, avatar and username", async () => {
      await privacy.updatePrivacySettings(u.a, { shareBodyWeight: true, confirmBodyShare: true });
      const view = (await profile.getFriendProfile(u.c, "ana"))!;
      expect(view.person).toMatchObject({ username: "ana", name: "friend.a" });
      expect(view).toMatchObject({ relation: "none", stats: null, achievements: null, workouts: null, routine: null, bodyWeight: null });
      expect(await profile.getFriendAchievementLog(u.c, "ana")).toBeNull();
      // A pending request does not open anything either.
      await friends.sendFriendRequest(u.c, "ana");
      expect((await profile.getFriendProfile(u.c, "ana"))!.stats).toBeNull();
    });

    it("unknown or blocked-by usernames are not found", async () => {
      expect(await profile.getFriendProfile(u.b, "nadie_existe")).toBeNull();
      await friends.blockUser(u.a, "beto");
      expect(await profile.getFriendProfile(u.b, "ana")).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  describe("copy routine", () => {
    it("copies into the viewer's account: global ids kept, custom exercises duplicated with their guide, no weights or notes", async () => {
      await befriend(u.a, u.b, "beto", "ana");
      await db.update(schema.exercises).set({ notes: "Nota privada de Ana" }).where(sql`${schema.exercises.id} = ${ids.custom}`);
      const before = await routines.getActiveRoutine(u.a);
      const result = await copy.copyFriendRoutine(u.b, "ana", "replace");
      expect(result).toMatchObject({ active: true, exercisesCreated: 1, name: "Rutina de Ana · de @ana" });

      const mine = (await routines.getActiveRoutine(u.b))!;
      expect(mine.id).toBe(result.routineId);
      expect(mine.days).toHaveLength(7);
      const [first, second] = mine.days[0]!.exercises;
      expect(first).toMatchObject({ exerciseId: ids.bench, sets: 4, repMin: 6, repMax: 8 });
      expect(second!.exerciseId).not.toBe(ids.custom);
      expect(second!.exerciseName).toBe("Remo invertido de Ana");
      // Only the prescription is stored: no weights.
      expect(Object.keys(second!).sort()).toEqual(["exerciseId", "exerciseName", "repMax", "repMin", "sets"]);

      const [dup] = await db.select().from(schema.exercises).where(sql`${schema.exercises.id} = ${second!.exerciseId}`);
      expect(dup).toMatchObject({ ownerUserId: u.b, name: "Remo invertido de Ana", tips: ["Aprieta los glúteos."], notes: "" });
      expect(dup!.instructions).toHaveLength(2);
      // A's exercise and routine are untouched; B has no workouts or sets.
      const [original] = await db.select().from(schema.exercises).where(sql`${schema.exercises.id} = ${ids.custom}`);
      expect(original!.ownerUserId).toBe(u.a);
      expect((await routines.getActiveRoutine(u.a))!.id).toBe(before!.id);
      const bWorkouts = await db.select().from(schema.workouts).where(sql`${schema.workouts.userId} = ${u.b}`);
      expect(bWorkouts).toEqual([]);

      // New mesocycle anchored at the copy's creation; provenance recorded.
      const [row] = await db.select().from(schema.routines).where(sql`${schema.routines.id} = ${result.routineId}`);
      expect(row).toMatchObject({ userId: u.b, cycleStartDate: null, copiedFromUserId: u.a, active: true });

      // A is told (B's activity is visible to friends by default).
      const [latest] = await notifications.listNotifications(u.a);
      expect(latest).toMatchObject({ type: "routine_copied", href: "/amigos/beto", text: "friend.b ha copiado tu rutina." });
    });

    it("saving as an inactive copy keeps the active routine and reuses the duplicated exercise", async () => {
      await befriend(u.a, u.b, "beto", "ana");
      const active = (await routines.getActiveRoutine(u.b))!;
      const result = await copy.copyFriendRoutine(u.b, "ana", "inactive");
      expect(result).toMatchObject({ active: false, exercisesCreated: 0 });
      expect((await routines.getActiveRoutine(u.b))!.id).toBe(active.id);
      const saved = await routines.listSavedRoutines(u.b);
      expect(saved.find((r) => r.id === result.routineId)).toMatchObject({ copiedFrom: "ana", days: 7 });
      // Activating it starts a new cycle this week.
      const activated = await routines.activateSavedRoutine(u.b, result.routineId, "2026-12-10");
      expect(activated.cycleAnchor).toBe("2026-12-07");
      await expect(routines.activateSavedRoutine(u.c, result.routineId)).rejects.toThrow(/no encontrada/);
    });

    it("needs a friendship and a shared routine; a private copier does not notify", async () => {
      await expect(copy.copyFriendRoutine(u.c, "ana", "replace")).rejects.toThrow(/No puedes ver/);
      await expect(copy.copyFriendRoutine(u.a, "ana", "replace")).rejects.toThrow(/tu rutina/);
      await befriend(u.a, u.c, "carla", "ana");
      await privacy.updatePrivacySettings(u.a, { shareRoutine: false });
      await expect(copy.copyFriendRoutine(u.c, "ana", "replace")).rejects.toThrow(/No puedes ver/);
      await privacy.updatePrivacySettings(u.a, { shareRoutine: true });
      await privacy.updatePrivacySettings(u.c, { activityVisibility: "nobody" });
      await copy.copyFriendRoutine(u.c, "ana", "inactive");
      expect((await notifications.listNotifications(u.a)).filter((n) => n.type === "routine_copied")).toEqual([]);
      expect(await routines.getActiveRoutine(u.c)).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  describe("notifications", () => {
    it("a re-sent request after the cooldown leaves one notification, not two", async () => {
      await friends.sendFriendRequest(u.c, "ana");
      const [request] = (await friends.listFriendRequests(u.a)).received;
      await friends.declineFriendRequest(u.a, request!.requestId);
      const later = new Date(Date.now() + (friends.DECLINED_COOLDOWN_DAYS + 1) * 86_400_000);
      expect(await friends.sendFriendRequest(u.c, "ana", later)).toBe("sent");
      expect((await notifications.listNotifications(u.a)).filter((n) => n.type === "friend_request")).toMatchObject([
        { read: false, href: "/amigos?tab=solicitudes" },
      ]);
    });

    it("opening the list deletes read notifications older than 90 days or beyond the newest 100; unread ones stay", async () => {
      const now = Date.now();
      const day = 86_400_000;
      const base = { userId: u.a, type: "routine_copied" as const, actorUserId: u.b };
      // 3 old: two read (deleted), one unread (kept).
      await db.insert(schema.notifications).values([
        { ...base, createdAt: new Date(now - 120 * day), readAt: new Date(now - 100 * day) },
        { ...base, createdAt: new Date(now - 95 * day), readAt: new Date(now - 94 * day) },
        { ...base, createdAt: new Date(now - 91 * day), readAt: null },
      ]);
      // 102 recent read ones: the 2 oldest of them fall outside the newest 100.
      await db.insert(schema.notifications).values(
        Array.from({ length: 102 }, (_, i) => ({ ...base, createdAt: new Date(now - (i + 1) * 60_000), readAt: new Date(now) })),
      );
      const list = await notifications.listNotifications(u.a);
      const rows = await db.select().from(schema.notifications).where(sql`${schema.notifications.userId} = ${u.a}`);
      expect(rows).toHaveLength(101);
      expect(rows.filter((r) => r.readAt === null)).toHaveLength(1);
      expect(rows.every((r) => r.readAt === null || r.createdAt.getTime() > now - 90 * day)).toBe(true);
      expect(list).toHaveLength(100);
      // Other people's notifications are untouched.
      await db.insert(schema.notifications).values({ ...base, userId: u.b, actorUserId: u.a, createdAt: new Date(now - 200 * day), readAt: new Date(now) });
      await notifications.listNotifications(u.a);
      expect(await db.select().from(schema.notifications).where(sql`${schema.notifications.userId} = ${u.b}`)).toHaveLength(1);
    });

    it("unread count, mark one / all read, scoped to the owner", async () => {
      await friends.sendFriendRequest(u.b, "ana");
      await friends.sendFriendRequest(u.c, "ana");
      expect(await notifications.countUnreadNotifications(u.a)).toBe(2);
      const [latest] = await notifications.listNotifications(u.a);
      await expect(notifications.markNotificationRead(u.b, latest!.id)).rejects.toThrow(/no encontrada/);
      expect(await notifications.countUnreadNotifications(u.a)).toBe(2);
      await notifications.markNotificationRead(u.a, latest!.id);
      expect(await notifications.countUnreadNotifications(u.a)).toBe(1);
      await notifications.markAllNotificationsRead(u.a);
      expect(await notifications.countUnreadNotifications(u.a)).toBe(0);
      expect((await notifications.listNotifications(u.a)).every((n) => n.read)).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  describe("amigos que entrenan hoy", () => {
    it("lists friends with a training day or a workout today, respecting privacy", async () => {
      expect(await activity.getFriendsTrainingToday(u.b)).toEqual([]);
      await befriend(u.a, u.b, "beto", "ana");
      expect(await activity.getFriendsTrainingToday(u.b)).toMatchObject([{ username: "ana", trained: true }]);
      expect((await activity.getFriendsTrainingToday(u.b))[0]!.dayTitle).toMatch(/^Día /);

      await privacy.updatePrivacySettings(u.a, { shareWorkouts: false });
      expect(await activity.getFriendsTrainingToday(u.b)).toMatchObject([{ username: "ana", trained: false }]);
      await privacy.updatePrivacySettings(u.a, { shareRoutine: false });
      expect(await activity.getFriendsTrainingToday(u.b)).toEqual([]);
      await privacy.updatePrivacySettings(u.a, { shareRoutine: true, shareWorkouts: true, activityVisibility: "nobody" });
      expect(await activity.getFriendsTrainingToday(u.b)).toEqual([]);
      // Not friends → never listed.
      expect(await activity.getFriendsTrainingToday(u.c)).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe("coach", () => {
    it("the athlete summary includes only the number of friends", async () => {
      const athlete = await import("@/server/athlete/service");
      await befriend(u.a, u.e, "eva", "ana");
      const summary = await athlete.getAthleteSummary(u.e);
      expect(summary.friendsCount).toBe(1);
      const json = JSON.stringify(summary);
      for (const leaked of ["Rutina de Ana", "Remo invertido de Ana", "friend.a", SECRET.injuries, SECRET.chat, SECRET.notes]) {
        expect(json).not.toContain(leaked);
      }
    });
  });

  // -------------------------------------------------------------------------
  describe("server actions (user from the session)", () => {
    it("authorize every client id against the session user", async () => {
      await friends.sendFriendRequest(u.a, "beto");
      const [request] = (await friends.listFriendRequests(u.b)).received;
      const [note] = await notifications.listNotifications(u.b);

      session.user = asUser(u.c, "carla");
      expect(await actions.acceptFriendRequestAction(request!.requestId)).toMatchObject({ ok: false });
      expect(await actions.declineFriendRequestAction(request!.requestId)).toMatchObject({ ok: false });
      expect(await actions.cancelFriendRequestAction(request!.requestId)).toMatchObject({ ok: false });
      expect(await actions.markNotificationReadAction(note!.id)).toMatchObject({ ok: false });
      expect(await actions.copyFriendRoutineAction("ana", "replace")).toMatchObject({ ok: false });
      const aRoutine = (await routines.getActiveRoutine(u.a))!;
      expect(await appActions.activateSavedRoutineAction(aRoutine.id)).toMatchObject({ ok: false });
      // Privacy input cannot target someone else.
      expect(await actions.updatePrivacyAction({ userId: u.a, shareRoutine: false } as never)).toMatchObject({ ok: false });
      expect(await access.relationBetween(u.a, u.b)).toBe("request_sent");
      expect(await notifications.countUnreadNotifications(u.b)).toBe(1);
      expect((await privacy.getPrivacySettings(u.a)).shareRoutine).toBe(true);

      // Search results never carry internal ids or emails.
      const search = await actions.searchUsersAction("ana");
      expect(search).toMatchObject({ ok: true, data: [{ username: "ana" }] });
      expect(JSON.stringify(search)).not.toContain(u.a);
      expect(JSON.stringify(search)).not.toContain("@example.com");

      // The rightful user succeeds.
      session.user = asUser(u.b, "beto");
      expect(await actions.markNotificationReadAction(note!.id)).toMatchObject({ ok: true });
      expect(await actions.acceptFriendRequestAction(request!.requestId)).toMatchObject({ ok: true });
      expect(await access.relationBetween(u.a, u.b)).toBe("friends");
      expect(await actions.copyFriendRoutineAction("ana", "inactive")).toMatchObject({ ok: true, data: { active: false } });
    });

    it("invite links resolve to their owner and can be rotated", async () => {
      session.user = asUser(u.a, "ana");
      const token = await usernames.getFriendInviteToken(u.a);
      expect(await usernames.getFriendInviteToken(u.a)).toBe(token);
      expect(await usernames.findUserIdByInviteToken(token)).toBe(u.a);
      const rotated = await actions.rotateInviteLinkAction();
      expect(rotated.ok).toBe(true);
      expect(await usernames.findUserIdByInviteToken(token)).toBeNull();
      if (rotated.ok) expect(await usernames.findUserIdByInviteToken(rotated.data)).toBe(u.a);
      expect(await usernames.findUserIdByInviteToken("../../etc")).toBeNull();
    });
  });
});
