/**
 * Web Push against a real Postgres (runs only with TEST_DATABASE_URL; the database is wiped).
 * No network: a fake sender records what would reach each device and can answer 404/410 or an
 * error. The app clock is fixed in America/Lima.
 *
 * Covers: storing, moving and removing a device's subscription; preferences (defaults,
 * validation, a kind turned off); dedupe by kind + key; the daily cap of automatic reminders
 * (social pushes and campaigns not counted); quiet hours; a gone device deleted and failures
 * counted; scheduler ticks that send the right reminders to seeded people (training day,
 * streak at risk, weekly goal) once, and never a monthly ranking push; members the membership
 * gate blocks get no pushes of any kind (bypass roles still do; nothing is filtered with TNT
 * off); the advisory lock; event pushes from in-app notifications (committed, unread, not
 * blocked); campaigns and their audiences; and that no payload carries an email or a member code.
 */
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PushDelivery, PushSender, PushTarget } from "@/server/push/sender";
import { createTestUser, truncateTables } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TEST_URL = process.env.TEST_DATABASE_URL;

/** Lima is UTC−5 all year. */
const lima = (date: string, time: string) => new Date(`${date}T${time}:00-05:00`);
const MONDAY = "2026-12-14";
const THURSDAY = "2026-12-17";

const SAN_MIGUEL = { id: "gym-sm", name: "Gimnasio Demo Deluxe", address: "Av. Ejemplo 123", district: "San Miguel" };

interface Recorded {
  endpoint: string;
  payload: { title: string; body: string; url: string; tag: string };
}

function fakeSender(answers: Record<string, PushDelivery> = {}): { sender: PushSender; sent: Recorded[] } {
  const sent: Recorded[] = [];
  return {
    sent,
    sender: {
      async send(target: PushTarget, payload: string) {
        sent.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
        return answers[target.endpoint] ?? { status: "ok" };
      },
    },
  };
}

const browserSubscription = (endpoint: string) => ({ endpoint, keys: { p256dh: `B${"A".repeat(86)}`, auth: "A".repeat(22) } });

describe.skipIf(!TEST_URL)("web push (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let push: typeof import("@/server/push/service");
  let campaigns: typeof import("@/server/push/campaigns");
  let events: typeof import("@/server/push/events");
  let scheduler: typeof import("@/server/push/scheduler");
  let senderModule: typeof import("@/server/push/sender");
  let friends: typeof import("@/server/social/friends");
  let notifications: typeof import("@/server/social/notifications");
  let gateway: typeof import("@/server/tnt/gateway");

  const endpoint = (userId: string, n = 1) => `https://push.example.com/send/${userId}-${n}`;
  const subscribe = (userId: string, n = 1) => push.subscribeDevice(userId, browserSubscription(endpoint(userId, n)), { userAgent: "Mozilla/5.0 test" });
  const logRows = () => db.select().from(schema.pushLog);

  async function user(name: string, options: { subscribed?: boolean } = {}) {
    const id = await createTestUser(`${name}@example.com`, name);
    if (options.subscribed !== false) await subscribe(id);
    return id;
  }

  /** An active routine scheduling `days` (ISO weekdays), active since 1 November. */
  async function routine(userId: string, days: Array<{ dayOfWeek: number; title: string; exercises: number }>) {
    const since = new Date("2026-11-01T12:00:00Z");
    await db.insert(schema.routines).values({
      userId,
      name: "Fuerza 3 días",
      active: true,
      createdAt: since,
      activatedAt: since,
      days: days.map((d) => ({
        dayOfWeek: d.dayOfWeek,
        title: d.title,
        exercises: Array.from({ length: d.exercises }, (_, i) => ({ exerciseId: `ex-${i}`, sets: 3, repMin: 8, repMax: 12 })),
      })),
    });
  }

  const trainedOn = (userId: string, ...dates: string[]) =>
    db.insert(schema.workouts).values(dates.map((performedOn) => ({ userId, performedOn })));

  /**
   * An active TNT link plus the cached snapshot with its branch (as a membership refresh stores
   * them). `current: false` → TNT's last answer says the membership is not current.
   */
  async function member(userId: string, options: { current?: boolean } = {}) {
    const memberId = `m-${userId.slice(0, 8)}`;
    await db.insert(schema.tntMemberLinks).values({ userId, tntMemberId: memberId, memberCode: `C-${memberId}`, method: "email" });
    await db.insert(schema.tntMembershipCache).values({
      userId,
      tntMemberId: memberId,
      summary: {
        member: { id: memberId, code: `C-${memberId}`, displayName: "Socio de prueba", status: "active" },
        homeGym: SAN_MIGUEL,
        membership: { isCurrent: options.current ?? true, current: null, scheduled: null },
        freeze: null,
      } as never,
      fetchedAt: new Date(),
      homeGymId: SAN_MIGUEL.id,
      homeGymName: SAN_MIGUEL.name,
      homeGymDistrict: SAN_MIGUEL.district,
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    schema = await import("@/db/schema");
    push = await import("@/server/push/service");
    campaigns = await import("@/server/push/campaigns");
    events = await import("@/server/push/events");
    scheduler = await import("@/server/push/scheduler");
    senderModule = await import("@/server/push/sender");
    friends = await import("@/server/social/friends");
    notifications = await import("@/server/social/notifications");
    gateway = await import("@/server/tnt/gateway");
  });

  beforeEach(async () => {
    vi.stubEnv("APP_TIMEZONE", "America/Lima");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(lima(MONDAY, "12:00"));
    await truncateTables();
    gateway.setTntGatewayForTests({ kind: "test" } as unknown as import("@/server/tnt/port").TntGateway);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    senderModule.setPushSenderForTests(undefined);
    events.setEventPushDeferForTests(undefined);
    gateway.setTntGatewayForTests(null);
  });

  afterAll(async () => {
    await closeDb?.();
  });

  // -------------------------------------------------------------------------
  describe("devices and preferences", () => {
    it("stores this device, moves it to whoever signs in on it and removes only one's own", async () => {
      const ana = await user("ana");
      const beto = await user("beto", { subscribed: false });
      expect(await push.isDeviceSubscribed(ana, endpoint(ana))).toBe(true);
      const [row] = await db.select().from(schema.pushSubscriptions);
      expect(row).toMatchObject({ userId: ana, failureCount: 0, userAgent: "Mozilla/5.0 test" });

      // The same phone, now signed in as beto.
      await push.subscribeDevice(beto, browserSubscription(endpoint(ana)));
      expect(await push.isDeviceSubscribed(ana, endpoint(ana))).toBe(false);
      expect(await push.isDeviceSubscribed(beto, endpoint(ana))).toBe(true);

      // ana cannot remove beto's device.
      await push.unsubscribeDevice(ana, endpoint(ana));
      expect(await db.select().from(schema.pushSubscriptions)).toHaveLength(1);
      await push.unsubscribeDevice(beto, endpoint(ana));
      expect(await db.select().from(schema.pushSubscriptions)).toHaveLength(0);
    });

    it("replaces a rotated subscription and rejects malformed ones", async () => {
      const ana = await user("ana");
      await push.subscribeDevice(ana, browserSubscription(endpoint(ana, 2)), { previousEndpoint: endpoint(ana) });
      const rows = await db.select({ endpoint: schema.pushSubscriptions.endpoint }).from(schema.pushSubscriptions);
      expect(rows).toEqual([{ endpoint: endpoint(ana, 2) }]);

      for (const bad of [null, {}, { endpoint: "http://push.example.com/x", keys: browserSubscription("x").keys }, browserSubscription("not a url"), { endpoint: endpoint(ana, 3), keys: { p256dh: "short", auth: "x" } }]) {
        await expect(push.subscribeDevice(ana, bad)).rejects.toThrow(push.INVALID_SUBSCRIPTION);
      }
    });

    it("starts from the defaults and validates every change", async () => {
      const ana = await user("ana");
      expect(await push.getPushPreferences(ana)).toMatchObject({ trainingReminder: true, morningTime: "07:00" });
      expect(await push.getPushPreferences(ana)).not.toHaveProperty("promotions");
      expect(await push.updatePushPreferences(ana, { social: false, morningTime: "08:30", unknown: 1 })).toMatchObject({ social: false, morningTime: "08:30" });
      expect(await push.getPushPreferences(ana)).toMatchObject({ social: false, morningTime: "08:30", trainingReminder: true });
      await expect(push.updatePushPreferences(ana, { morningTime: "05:00" })).rejects.toThrow(push.INVALID_MORNING_TIME);
      await expect(push.updatePushPreferences(ana, { motivation: "yes" })).rejects.toThrow();
    });

    it("never lets anyone turn gym promotions and events off", async () => {
      const ana = await user("ana");
      expect(await push.updatePushPreferences(ana, { promotions: false, social: false })).not.toHaveProperty("promotions");
      const [row] = await db.select().from(schema.notificationPreferences).where(eq(schema.notificationPreferences.userId, ana));
      expect(row).toMatchObject({ social: false, promotions: true });
    });
  });

  // -------------------------------------------------------------------------
  describe("delivery rules", () => {
    const reminder = (key: string, kind: "training_reminder" | "streak_risk" | "weekly_goal" | "motivation" = "training_reminder") => ({
      kind,
      dedupeKey: key,
      title: "Hoy te toca Pierna",
      body: "5 ejercicios · Fuerza",
      url: "/",
    });

    it("sends to every device of the person, once per kind and key", async () => {
      const ana = await user("ana");
      await subscribe(ana, 2);
      const { sender, sent } = fakeSender();
      expect(await push.sendToUser(ana, reminder(MONDAY), { sender })).toEqual({ userId: ana, status: "sent", devices: 2 });
      expect(sent.map((s) => s.endpoint).sort()).toEqual([endpoint(ana), endpoint(ana, 2)].sort());
      expect(sent[0]!.payload).toEqual({ title: "Hoy te toca Pierna", body: "5 ejercicios · Fuerza", url: "/", tag: `training_reminder:${MONDAY}` });
      expect(await push.sendToUser(ana, reminder(MONDAY), { sender })).toMatchObject({ status: "skipped", reason: "duplicate" });
      expect(sent).toHaveLength(2);
      const [sub] = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.endpoint, endpoint(ana)));
      expect(sub!.lastSuccessAt).not.toBeNull();
    });

    it("respects the person's preference and needs a subscribed device", async () => {
      const ana = await user("ana");
      const nadie = await user("nadie", { subscribed: false });
      await push.updatePushPreferences(ana, { trainingReminder: false });
      const { sender, sent } = fakeSender();
      expect(await push.sendToUser(ana, reminder(MONDAY), { sender })).toMatchObject({ status: "skipped", reason: "preference" });
      expect(await push.sendToUser(nadie, reminder(MONDAY), { sender })).toMatchObject({ status: "skipped", reason: "no_subscription" });
      expect(sent).toHaveLength(0);
      expect(await logRows()).toHaveLength(0);
    });

    it("caps automatic reminders at two a day; social pushes and campaigns do not count", async () => {
      const ana = await user("ana");
      const { sender, sent } = fakeSender();
      expect((await push.sendToUser(ana, reminder(MONDAY, "training_reminder"), { sender })).status).toBe("sent");
      expect((await push.sendToUser(ana, reminder(MONDAY, "streak_risk"), { sender })).status).toBe("sent");
      expect(await push.sendToUser(ana, reminder("2026-12-14", "weekly_goal"), { sender })).toMatchObject({ status: "skipped", reason: "daily_cap" });
      expect((await push.sendToUser(ana, { kind: "social", dedupeKey: "n-1", title: "Nuevo reto", body: "x", url: "/" }, { sender })).status).toBe("sent");
      expect((await push.sendToUser(ana, { kind: "promotions", dedupeKey: "campaign:1", title: "Promo", body: "x", url: "/" }, { sender })).status).toBe("sent");
      expect(sent).toHaveLength(4);
      // The next app day starts a new count.
      vi.setSystemTime(lima("2026-12-15", "08:00"));
      expect((await push.sendToUser(ana, reminder("2026-12-15"), { sender })).status).toBe("sent");
    });

    it("sends nothing during the quiet hours (21:00–07:00 Lima) and logs nothing", async () => {
      const ana = await user("ana");
      const { sender, sent } = fakeSender();
      for (const time of ["21:00", "23:30", "06:59"]) {
        vi.setSystemTime(lima(MONDAY, time));
        expect(await push.sendToUser(ana, { kind: "social", dedupeKey: `n-${time}`, title: "x", body: "y", url: "/" }, { sender })).toMatchObject({
          status: "skipped",
          reason: "quiet_hours",
        });
      }
      expect(sent).toHaveLength(0);
      expect(await logRows()).toHaveLength(0);
    });

    it("sends the door-scan welcome in the quiet hours too, once per event, even with every switch off", async () => {
      const ana = await user("ana");
      await push.updatePushPreferences(ana, { trainingReminder: false, streakRisk: false, weeklyGoal: false, social: false, motivation: false });
      const { sender, sent } = fakeSender();
      vi.setSystemTime(lima(MONDAY, "06:30"));
      const welcome = { kind: "access" as const, dedupeKey: "access:evt-1", title: "¡Hola, Ana!", body: "Te damos la bienvenida.", url: "/" };
      const outcomes = await push.deliverPushes(
        [
          { userId: ana, message: welcome },
          { userId: ana, message: { kind: "social", dedupeKey: "n-1", title: "x", body: "y", url: "/" } },
        ],
        { sender },
      );
      expect(outcomes).toMatchObject([{ status: "sent" }, { status: "skipped", reason: "quiet_hours" }]);
      expect(await push.sendToUser(ana, welcome, { sender })).toMatchObject({ status: "skipped", reason: "duplicate" });
      expect(sent).toHaveLength(1);
    });

    it("greets a fresh granted door scan once, however many polls see it; old scans and denials send nothing", async () => {
      const access = await import("@/server/push/accessWelcome");
      access.resetAccessWelcomeMemo();
      const ana = await user("ana");
      const { sender, sent } = fakeSender();
      const now = lima(MONDAY, "05:10");
      vi.setSystemTime(now);
      const scan = (id: string, secondsAgo: number, outcome: "granted" | "denied" = "granted") => ({
        id,
        outcome,
        occurredAt: new Date(now.getTime() - secondsAgo * 1000).toISOString(),
      });
      const who = { id: ana, name: "Ana Pérez" };
      expect(await access.sendAccessWelcomePush(who, scan("evt-1", 4), { sender })).toMatchObject({ status: "sent" });
      expect(await access.sendAccessWelcomePush(who, scan("evt-1", 4), { sender })).toBeNull();
      expect(await access.sendAccessWelcomePush(who, scan("evt-old", 600), { sender })).toBeNull();
      expect(await access.sendAccessWelcomePush(who, scan("evt-no", 4, "denied"), { sender })).toBeNull();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.payload).toMatchObject({ body: "Te damos la bienvenida. Es hora de entrenar.", url: "/", tag: "access-welcome" });
      expect(JSON.stringify(sent[0]!.payload)).not.toContain("evt-1");
      // A restarted process (memo empty) still sends it once: push_log dedupes.
      access.resetAccessWelcomeMemo();
      expect(await access.sendAccessWelcomePush(who, scan("evt-1", 4), { sender })).toMatchObject({ status: "skipped", reason: "duplicate" });
      expect(sent).toHaveLength(1);
    });

    it("deletes devices the push service reports gone and counts other failures", async () => {
      const ana = await user("ana");
      await subscribe(ana, 2);
      await subscribe(ana, 3);
      const { sender } = fakeSender({
        [endpoint(ana, 2)]: { status: "gone" },
        [endpoint(ana, 3)]: { status: "error", statusCode: 500 },
      });
      vi.spyOn(console, "warn").mockImplementation(() => {});
      expect(await push.sendToUser(ana, reminder(MONDAY), { sender })).toMatchObject({ status: "sent", devices: 1 });
      const rows = await db.select().from(schema.pushSubscriptions);
      expect(rows.map((r) => [r.endpoint, r.failureCount]).sort()).toEqual(
        [
          [endpoint(ana), 0],
          [endpoint(ana, 3), 1],
        ].sort(),
      );

      // Only failing devices left: claimed but failed (not retried with the same key).
      const failing = fakeSender({ [endpoint(ana)]: { status: "error", statusCode: null }, [endpoint(ana, 3)]: { status: "gone" } });
      expect(await push.sendToUser(ana, { kind: "social", dedupeKey: "n-2", title: "x", body: "y", url: "/" }, { sender: failing.sender })).toMatchObject({
        status: "failed",
      });
      expect(await db.select().from(schema.pushSubscriptions)).toHaveLength(1);
    });

    it("is off without a configured sender and never throws", async () => {
      const ana = await user("ana");
      expect(await push.sendToUser(ana, reminder(MONDAY), { sender: null })).toMatchObject({ status: "skipped", reason: "disabled" });
      const broken: PushSender = {
        send: async () => {
          throw new Error("network down");
        },
      };
      vi.spyOn(console, "warn").mockImplementation(() => {});
      expect(await push.sendToUser(ana, reminder(MONDAY), { sender: broken })).toMatchObject({ status: "failed" });
    });
  });

  // -------------------------------------------------------------------------
  describe("scheduler", () => {
    it("reminds people with a routine day today at their morning time, once", async () => {
      const ana = await user("ana");
      const beto = await user("beto");
      const carla = await user("carla");
      const dani = await user("dani", { subscribed: false });
      const eva = await user("eva");
      for (const id of [ana, beto, carla, dani, eva]) await routine(id, [{ dayOfWeek: 1, title: "Pierna", exercises: 5 }]);
      await trainedOn(beto, MONDAY); // already trained this morning
      await push.updatePushPreferences(carla, { morningTime: "09:00" });
      await db.update(schema.routines).set({ days: [{ dayOfWeek: 2, title: "Torso", exercises: [] }] }).where(eq(schema.routines.userId, eva)); // rest day

      const { sender, sent } = fakeSender();
      const tick = await scheduler.runPushTick({ sender, now: lima(MONDAY, "07:05") });
      expect(tick).toMatchObject({ status: "ok", people: 4, sent: 1 });
      expect(sent).toEqual([
        { endpoint: endpoint(ana), payload: { title: "Hoy te toca Pierna", body: "5 ejercicios · Fuerza 3 días", url: "/", tag: `training_reminder:${MONDAY}` } },
      ]);

      // Five minutes later: already sent.
      expect(await scheduler.runPushTick({ sender, now: lima(MONDAY, "07:10") })).toMatchObject({ status: "ok", sent: 0 });
      // carla at her own time.
      await scheduler.runPushTick({ sender, now: lima(MONDAY, "09:00") });
      expect(sent.map((s) => s.endpoint)).toEqual([endpoint(ana), endpoint(carla)]);
      // Nothing at night.
      expect(await scheduler.runPushTick({ sender, now: lima(MONDAY, "22:00") })).toEqual({ status: "quiet" });
    });

    it("warns at 19:00 when a streak of 3+ is at risk", async () => {
      const ana = await user("ana");
      const beto = await user("beto");
      for (const id of [ana, beto]) {
        await routine(id, [
          { dayOfWeek: 1, title: "Pierna", exercises: 4 },
          { dayOfWeek: 3, title: "Torso", exercises: 4 },
          { dayOfWeek: 5, title: "Full body", exercises: 4 },
        ]);
      }
      await trainedOn(ana, "2026-12-07", "2026-12-09", "2026-12-11"); // streak 3, today pending
      await trainedOn(beto, "2026-12-09", "2026-12-11"); // streak 2
      const { sender, sent } = fakeSender();
      await scheduler.runPushTick({ sender, now: lima(MONDAY, "19:05") });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ endpoint: endpoint(ana), payload: { title: "Te falta hoy para mantener tu racha de 3", url: "/" } });

      // Once trained, nothing (another day, same rule).
      await trainedOn(ana, "2026-12-16");
      await scheduler.runPushTick({ sender, now: lima("2026-12-16", "19:05") });
      expect(sent).toHaveLength(1);
    });

    it("reminds TNT members of their weekly goal on Thursday while it is reachable", async () => {
      const ana = await user("ana");
      const beto = await user("beto");
      const zoe = await user("zoe"); // not linked
      for (const id of [ana, beto]) await member(id);
      await db.insert(schema.attendanceGoals).values([
        { userId: ana, weeklyGoal: 4, effectiveWeek: MONDAY },
        { userId: beto, weeklyGoal: 2, effectiveWeek: MONDAY },
        { userId: zoe, weeklyGoal: 2, effectiveWeek: MONDAY },
      ]);
      await db.insert(schema.gymVisits).values([
        { userId: ana, visitDate: "2026-12-15" },
        { userId: beto, visitDate: "2026-12-15" },
        { userId: beto, visitDate: "2026-12-16" },
      ]);
      const { sender, sent } = fakeSender();
      await scheduler.runPushTick({ sender, now: lima(THURSDAY, "18:05") });
      expect(sent.map((s) => [s.endpoint, s.payload.title])).toEqual([[endpoint(ana), "Te faltan 3 visitas para tu meta de la semana"]]);
    });

    it("never pushes a monthly ranking place (removed), not even to last month's winner", async () => {
      const ana = await user("ana");
      const beto = await user("beto");
      for (const id of [ana, beto]) await member(id);
      await db.insert(schema.gymVisits).values([
        { userId: ana, visitDate: "2026-11-02" },
        { userId: ana, visitDate: "2026-11-03" },
        { userId: beto, visitDate: "2026-11-02" },
      ]);
      const { sender, sent } = fakeSender();
      for (const time of ["10:05", "12:00", "15:30"]) await scheduler.runPushTick({ sender, now: lima("2026-12-03", time) });
      expect(sent.filter((s) => s.payload.tag.startsWith("monthly_results:"))).toEqual([]);
      expect((await logRows()).filter((r) => r.kind === "monthly_results")).toEqual([]);
    });

    it("skips members the membership gate blocks; bypass roles still get their reminders", async () => {
      vi.stubEnv("ADMIN_EMAILS", "fede@example.com");
      const people = {
        ana: await user("ana"), // current member
        beto: await user("beto"), // membership not current
        carla: await user("carla"), // only a revoked link
        dani: await user("dani"), // not current, but a trainer
        eva: await user("eva"), // not current, but invited
        fede: await user("fede"), // only a revoked link, but an admin
        gaby: await user("gaby"), // not current, but active TNT staff
        hugo: await user("hugo"), // active link without a cached answer (TNT no longer knows them)
        ines: await user("ines"), // never linked
      };
      for (const id of Object.values(people)) await routine(id, [{ dayOfWeek: 1, title: "Pierna", exercises: 5 }]);
      await member(people.ana);
      for (const id of [people.beto, people.dani, people.eva, people.gaby]) await member(id, { current: false });
      for (const id of [people.carla, people.fede]) {
        await db
          .insert(schema.tntMemberLinks)
          .values({ userId: id, tntMemberId: `old-${id.slice(0, 8)}`, memberCode: "OLD", method: "email", revokedAt: lima("2026-12-01", "12:00") });
      }
      await db.insert(schema.tntMemberLinks).values({ userId: people.hugo, tntMemberId: "m-hugo", memberCode: "C-HUGO", method: "email" });
      await db.insert(schema.trainerProfiles).values({ userId: people.dani, source: "admin" });
      await db.insert(schema.invites).values({ email: "eva@example.com" });
      await db
        .insert(schema.tntIdentityChecks)
        .values({ email: "gaby@example.com", staffId: "s-1", staffActive: true, staffRole: "receptionist", checkedAt: lima(MONDAY, "06:00") });

      const { sender, sent } = fakeSender();
      const tick = await scheduler.runPushTick({ sender, now: lima(MONDAY, "07:05") });
      const reached = [people.ana, people.dani, people.eva, people.fede, people.gaby, people.ines];
      expect(tick).toMatchObject({ status: "ok", people: reached.length, sent: reached.length });
      expect(sent.map((s) => s.endpoint).sort()).toEqual(reached.map((id) => endpoint(id)).sort());

      // Every other push is skipped too: social, motivation, campaigns.
      const direct = await push.sendToUsers(
        Object.values(people),
        { kind: "social", dedupeKey: "n-1", title: "Hola", body: "Prueba", url: "/" },
        { sender, now: lima(MONDAY, "12:00") },
      );
      expect(direct).toMatchObject({ sent: reached.length, skipped: { membership: 3 } });
      expect((await campaigns.listPushAudience({ scope: "all" })).sort()).toEqual([...reached].sort());
      expect(await campaigns.countPushAudience({ scope: "all" })).toBe(reached.length);

      // With TNT off the gate does not apply: everyone subscribed is reached.
      gateway.setTntGatewayForTests({ kind: "disabled" } as unknown as import("@/server/tnt/port").TntGateway);
      expect(await campaigns.countPushAudience({ scope: "all" })).toBe(Object.keys(people).length);
    });

    it("pushes again to a member once their cached membership is current", async () => {
      const ana = await user("ana");
      await member(ana, { current: false });
      await routine(ana, [{ dayOfWeek: 1, title: "Pierna", exercises: 5 }]);
      const { sender, sent } = fakeSender();
      await scheduler.runPushTick({ sender, now: lima(MONDAY, "07:05") });
      expect(sent).toHaveLength(0);
      expect(await logRows()).toHaveLength(0);
      // They paid and opened the app: the gate stored TNT's new answer.
      await db
        .update(schema.tntMembershipCache)
        .set({ summary: sql`jsonb_set(summary, '{membership,isCurrent}', 'true'::jsonb)` })
        .where(eq(schema.tntMembershipCache.userId, ana));
      await scheduler.runPushTick({ sender, now: lima(MONDAY, "07:10") });
      expect(sent.map((s) => s.endpoint)).toEqual([endpoint(ana)]);
    });

    it("skips while another tick holds the advisory lock, and never double-sends", async () => {
      const ana = await user("ana");
      await routine(ana, [{ dayOfWeek: 1, title: "Pierna", exercises: 5 }]);
      const { sender, sent } = fakeSender();
      let release!: () => void;
      let acquired!: () => void;
      const held = new Promise<void>((r) => (release = r));
      const locked = new Promise<void>((r) => (acquired = r));
      const holder = db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(${scheduler.PUSH_SCHEDULER_LOCK}::bigint)`);
        acquired();
        await held;
      });
      await locked;
      expect(await scheduler.runPushTick({ sender, now: lima(MONDAY, "07:05") })).toEqual({ status: "locked" });
      expect(sent).toHaveLength(0);
      release();
      await holder;

      const results = await Promise.all([
        scheduler.runPushTick({ sender, now: lima(MONDAY, "07:05") }),
        scheduler.runPushTick({ sender, now: lima(MONDAY, "07:05") }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual(expect.arrayContaining(["ok"]));
      expect(sent).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------
  describe("event pushes", () => {
    function captureQueue() {
      const tasks: Array<() => Promise<void>> = [];
      events.setEventPushDeferForTests((task) => tasks.push(task));
      return { run: async () => Promise.all(tasks.splice(0).map((t) => t())) };
    }

    it("pushes a friend request after it is committed, with the sender's name only", async () => {
      const ana = await user("ana");
      const beto = await user("beto");
      await db.update(schema.users).set({ name: "Ana Torres" }).where(eq(schema.users.id, ana));
      const { sender, sent } = fakeSender();
      senderModule.setPushSenderForTests(sender);
      const queue = captureQueue();
      await friends.sendFriendRequest(ana, "beto");
      await queue.run();
      expect(sent).toEqual([
        {
          endpoint: endpoint(beto),
          payload: { title: "Nueva solicitud de amistad", body: "Ana Torres quiere ser tu amigo en la app.", url: "/amigos?tab=solicitudes", tag: expect.stringMatching(/^social:/) },
        },
      ]);
    });

    it("pushes nothing for a rolled-back, read or blocked notification, nor at night", async () => {
      const ana = await user("ana");
      const beto = await user("beto");
      const { sender, sent } = fakeSender();
      senderModule.setPushSenderForTests(sender);
      const queue = captureQueue();

      await expect(
        db.transaction(async (tx) => {
          await notifications.createNotification(tx, { userId: beto, type: "friend_request", actorUserId: ana });
          throw new Error("rollback");
        }),
      ).rejects.toThrow("rollback");
      await queue.run();

      await notifications.createNotification(db, { userId: beto, type: "challenge_invite", actorUserId: ana });
      await notifications.markAllNotificationsRead(beto);
      await queue.run();

      // Not a push type: in-app only.
      await notifications.createNotification(db, { userId: beto, type: "routine_copied", actorUserId: ana });
      await queue.run();

      await notifications.createNotification(db, { userId: beto, type: "session_invite", actorUserId: ana });
      await db.insert(schema.userBlocks).values({ blockerId: beto, blockedId: ana });
      await queue.run();
      expect(sent).toHaveLength(0);

      await db.delete(schema.userBlocks);
      vi.setSystemTime(lima(MONDAY, "22:30"));
      await notifications.createNotification(db, { userId: beto, type: "friend_accepted", actorUserId: ana });
      await queue.run();
      expect(sent).toHaveLength(0);
      // Still there in the app.
      expect((await notifications.listNotifications(beto)).some((n) => n.type === "friend_accepted")).toBe(true);
    });

    it("pushes nothing to a member the membership gate blocks", async () => {
      const ana = await user("ana");
      const beto = await user("beto");
      await member(beto, { current: false });
      const { sender, sent } = fakeSender();
      senderModule.setPushSenderForTests(sender);
      const queue = captureQueue();
      await friends.sendFriendRequest(ana, "beto");
      await queue.run();
      expect(sent).toHaveLength(0);
      // Still in the app for when they come back.
      expect((await notifications.listNotifications(beto)).some((n) => n.type === "friend_request")).toBe(true);
    });

    it("respects the social preference", async () => {
      const ana = await user("ana");
      const beto = await user("beto");
      await push.updatePushPreferences(beto, { social: false });
      const { sender, sent } = fakeSender();
      senderModule.setPushSenderForTests(sender);
      const queue = captureQueue();
      await friends.sendFriendRequest(ana, "beto");
      await queue.run();
      expect(sent).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  describe("campaigns", () => {
    it("reaches every subscribed person, even an old row with promotions off, once per campaign", async () => {
      const ana = await user("ana");
      const beto = await user("beto");
      const carla = await user("carla");
      await user("dani", { subscribed: false });
      // Stored before the switch was removed: it no longer filters anyone out.
      await db.insert(schema.notificationPreferences).values({ userId: carla, promotions: false });
      await member(beto);

      expect((await campaigns.listPushAudience({ scope: "all" })).sort()).toEqual([ana, beto, carla].sort());
      expect(await campaigns.listPushAudience({ scope: "tnt_linked" })).toEqual([beto]);
      expect(await campaigns.listPushAudience({ scope: "district", district: " san miguel " })).toEqual([beto]);
      expect(await campaigns.listPushAudience({ scope: "district", district: "Los Olivos" })).toEqual([]);
      expect((await campaigns.listPushAudience({ scope: "users", userIds: [carla, ana] })).sort()).toEqual([ana, carla].sort());
      expect(await campaigns.countPushAudience({ scope: "all" })).toBe(3);

      const { sender, sent } = fakeSender();
      const message = { campaignId: "promo-diciembre", title: "Promo de diciembre", body: "Trae a un amigo gratis esta semana.", url: "/" };
      expect(await campaigns.sendCampaign(message, { scope: "all" }, { sender })).toEqual({ audience: 3, sent: 3, failed: 0, skipped: {} });
      expect(sent.map((s) => s.endpoint)).toContain(endpoint(carla));
      expect(sent.every((s) => s.payload.tag === "promotions:campaign:promo-diciembre")).toBe(true);
      expect(await campaigns.sendCampaign(message, { scope: "all" }, { sender })).toEqual({ audience: 3, sent: 0, failed: 0, skipped: { duplicate: 3 } });

      expect(campaigns.campaignError({ title: "", body: "x" })).toBe("Escribe un título.");
      await expect(campaigns.sendCampaign({ ...message, campaignId: "x", url: "https://example.com" }, { scope: "all" }, { sender })).rejects.toThrow(
        "El enlace debe ser una sección de la app",
      );
    });
  });

  // -------------------------------------------------------------------------
  it("never puts an email or a member code in a payload", async () => {
    const ana = await user("ana");
    const beto = await user("beto");
    await member(ana);
    await member(beto);
    await routine(ana, [{ dayOfWeek: 1, title: "Pierna", exercises: 3 }]);
    const { sender, sent } = fakeSender();
    senderModule.setPushSenderForTests(sender);
    const tasks: Array<() => Promise<void>> = [];
    events.setEventPushDeferForTests((task) => tasks.push(task));
    await friends.sendFriendRequest(ana, "beto");
    await Promise.all(tasks.map((t) => t()));
    await scheduler.runPushTick({ sender, now: lima(MONDAY, "07:05") });
    expect(sent.length).toBeGreaterThanOrEqual(2);
    const all = JSON.stringify(sent.map((s) => s.payload));
    expect(all).not.toMatch(/@example\.com|C-m-|gym-sm/);
  });
});
