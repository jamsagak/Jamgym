/**
 * Admin campaigns ("Notificaciones a socios") against a real Postgres (runs only with
 * TEST_DATABASE_URL; the database is wiped). No network: a fake sender records each push. The
 * app clock is fixed in America/Lima.
 *
 * Covers: admins only; the audience (everyone, a district, without trainers) with no
 * "Promociones y eventos" opt-out (an old row stored as off still counts and receives it), for
 * the live count and the delivery; "Enviar ahora" (in-app
 * announcement for everyone reached, push to subscribed devices, counts stored, nothing twice);
 * quiet hours; scheduling sent by the scheduler tick, canceled or expired; an interrupted
 * delivery resumed without repeats and with accurate counts; members the membership gate blocks
 * left out of the count and the delivery (bypass roles kept); in-app only when push is off; the
 * daily limit; and that no payload carries an email or a member code.
 */
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DAILY_LIMIT_ERROR } from "@/domain/campaigns";
import type { PushSender, PushTarget } from "@/server/push/sender";
import { createTestUser, truncateTables } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TEST_URL = process.env.TEST_DATABASE_URL;

/** Lima is UTC−5 all year. */
const lima = (date: string, time: string) => new Date(`${date}T${time}:00-05:00`);
const MONDAY = "2026-12-14";
const TUESDAY = "2026-12-15";

interface Recorded {
  endpoint: string;
  payload: { title: string; body: string; url: string; tag: string };
}

function fakeSender(): { sender: PushSender; sent: Recorded[] } {
  const sent: Recorded[] = [];
  return {
    sent,
    sender: {
      async send(target: PushTarget, payload: string) {
        sent.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
        return { status: "ok" };
      },
    },
  };
}

const browserSubscription = (endpoint: string) => ({ endpoint, keys: { p256dh: `B${"A".repeat(86)}`, auth: "A".repeat(22) } });

describe.skipIf(!TEST_URL)("admin campaigns (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let push: typeof import("@/server/push/service");
  let campaigns: typeof import("@/server/push/adminCampaigns");
  let scheduler: typeof import("@/server/push/scheduler");
  let notifications: typeof import("@/server/social/notifications");
  let gateway: typeof import("@/server/tnt/gateway");

  const endpoint = (userId: string) => `https://push.example.com/send/${userId}`;

  async function user(name: string, options: { subscribed?: boolean } = {}) {
    const id = await createTestUser(`${name}@example.com`, name);
    if (options.subscribed !== false) await push.subscribeDevice(id, browserSubscription(endpoint(id)));
    return id;
  }

  /**
   * An active TNT link plus the cached snapshot with its home branch in `district`.
   * `current: false` → TNT's last answer says the membership is not current.
   */
  async function member(userId: string, district: string, options: { current?: boolean } = {}) {
    const memberId = `m-${userId.slice(0, 8)}`;
    const gym = { id: `gym-${district}`, name: `Sede ${district}`, address: "Av. Ejemplo 123", district };
    await db.insert(schema.tntMemberLinks).values({ userId, tntMemberId: memberId, memberCode: `C-${memberId}`, method: "email" });
    await db.insert(schema.tntMembershipCache).values({
      userId,
      tntMemberId: memberId,
      summary: {
        member: { id: memberId, code: `C-${memberId}`, displayName: "Socio de prueba", status: "active" },
        homeGym: gym,
        membership: { isCurrent: options.current ?? true, current: null, scheduled: null },
        freeze: null,
      } as never,
      fetchedAt: new Date(),
      homeGymId: gym.id,
      homeGymName: gym.name,
      homeGymDistrict: district,
    });
  }

  const trainer = (userId: string) => db.insert(schema.trainerProfiles).values({ userId, source: "admin" });

  /**
   * admin (no link), ana and eva (San Miguel; eva without a phone), tito (San Miguel, trainer),
   * dani (San Miguel, an old row with promotions off: still reached), beto (Los Olivos), carla (no link).
   */
  async function gym() {
    const admin = await user("admin", { subscribed: false });
    const ana = await user("ana");
    const eva = await user("eva", { subscribed: false });
    const tito = await user("tito");
    const dani = await user("dani");
    const beto = await user("beto");
    const carla = await user("carla");
    for (const id of [ana, eva, tito, dani]) await member(id, "SAN MIGUEL ");
    await member(beto, "Los Olivos");
    await trainer(tito);
    // Stored before the switch was removed (the service no longer accepts it).
    await db.insert(schema.notificationPreferences).values({ userId: dani, promotions: false });
    return { admin, ana, eva, tito, dani, beto, carla, actor: { id: admin, isAdmin: true } };
  }

  const draft = { title: "Promo de diciembre", body: "Trae a un amigo gratis esta semana.", url: "/membresia" };
  const campaignRow = async (id: string) => (await db.select().from(schema.pushCampaigns).where(eq(schema.pushCampaigns.id, id)))[0]!;
  const announcementsOf = (id: string) =>
    db.select({ userId: schema.notifications.userId }).from(schema.notifications).where(eq(schema.notifications.entityId, id));

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    schema = await import("@/db/schema");
    push = await import("@/server/push/service");
    campaigns = await import("@/server/push/adminCampaigns");
    scheduler = await import("@/server/push/scheduler");
    notifications = await import("@/server/social/notifications");
    gateway = await import("@/server/tnt/gateway");
  });

  beforeEach(async () => {
    vi.stubEnv("APP_TIMEZONE", "America/Lima");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(lima(MONDAY, "12:00"));
    await truncateTables();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    gateway.setTntGatewayForTests(null);
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("is for admins only", async () => {
    const { ana } = await gym();
    const member = { id: ana, isAdmin: false };
    const all = { scope: "all", excludeTrainers: false };
    await expect(campaigns.previewCampaignAudience(member, all)).rejects.toThrow(campaigns.ADMIN_ONLY);
    await expect(campaigns.listCampaignDistricts(member)).rejects.toThrow(campaigns.ADMIN_ONLY);
    await expect(campaigns.listCampaigns(member)).rejects.toThrow(campaigns.ADMIN_ONLY);
    await expect(campaigns.createCampaign(member, { ...draft, audience: all, sendAt: null })).rejects.toThrow(campaigns.ADMIN_ONLY);
    await expect(campaigns.cancelCampaign(member, "00000000-0000-0000-0000-000000000000")).rejects.toThrow(campaigns.ADMIN_ONLY);
    expect(await db.select().from(schema.pushCampaigns)).toHaveLength(0);
  });

  it("counts the audience by district and without trainers, never filtering by a promotions opt-out", async () => {
    const { actor, admin, ana, eva, tito, dani, beto, carla } = await gym();
    expect(await campaigns.listCampaignDistricts(actor)).toEqual([
      { district: "Los Olivos", label: "Los Olivos", members: 1 },
      { district: "SAN MIGUEL", label: "San Miguel", members: 4 },
    ]);
    // Everyone, dani included (her stored promotions=false is ignored); phones: ana, tito, dani, beto, carla.
    expect(await campaigns.previewCampaignAudience(actor, { scope: "all" })).toEqual({ recipients: 7, phones: 5 });
    expect(await campaigns.previewCampaignAudience(actor, { scope: "all", excludeTrainers: true })).toEqual({ recipients: 6, phones: 4 });
    expect(await campaigns.previewCampaignAudience(actor, { scope: "district", district: "san miguel" })).toEqual({ recipients: 4, phones: 3 });
    expect(await campaigns.previewCampaignAudience(actor, { scope: "district", district: "San Miguel", excludeTrainers: true })).toEqual({
      recipients: 3,
      phones: 2,
    });
    expect((await campaigns.listCampaignRecipients({ scope: "district", district: "San Miguel", excludeTrainers: false })).sort()).toEqual(
      [ana, eva, tito, dani].sort(),
    );
    expect((await campaigns.listCampaignRecipients({ scope: "all", excludeTrainers: true })).sort()).toEqual([admin, ana, eva, dani, beto, carla].sort());
    await expect(campaigns.previewCampaignAudience(actor, { scope: "users", userIds: [ana] })).rejects.toThrow(campaigns.INVALID_AUDIENCE);
  });

  it("sends now: an in-app announcement for everyone reached and a push to their phones, once", async () => {
    const { actor, ana, eva, tito, dani, beto } = await gym();
    const { sender, sent } = fakeSender();
    const result = await campaigns.createCampaign(
      actor,
      { ...draft, audience: { scope: "district", district: "San Miguel", excludeTrainers: true }, sendAt: null },
      { sender },
    );
    expect(result).toMatchObject({ status: "sent", recipients: 3, sent: 2, failed: 0 });

    // Push: ana and dani (eva has no phone, tito is a trainer, beto is elsewhere). dani's old
    // promotions=false no longer keeps the campaign from her.
    expect(sent.map((s) => s.endpoint).sort()).toEqual([ana, dani].map(endpoint).sort());
    for (const s of sent) expect(s.payload).toEqual({ title: draft.title, body: draft.body, url: "/membresia", tag: `promotions:campaign:${result.id}` });
    // In-app: ana, eva and dani.
    expect((await announcementsOf(result.id)).map((r) => r.userId).sort()).toEqual([ana, eva, dani].sort());
    expect((await notifications.listNotifications(dani)).length).toBe(1);
    for (const nobody of [tito, beto]) expect((await notifications.listNotifications(nobody)).length).toBe(0);

    const [shown] = await notifications.listNotifications(eva);
    expect(shown).toMatchObject({ type: "announcement", headline: draft.title, text: draft.body, href: "/membresia", actor: null, read: false });
    expect(await notifications.countUnreadNotifications(eva)).toBe(1);

    const row = await campaignRow(result.id);
    expect(row).toMatchObject({ status: "sent", recipientCount: 3, sentCount: 2, failedCount: 0, createdBy: actor.id, url: "/membresia" });
    expect(row.audience).toEqual({ scope: "district", district: "San Miguel", excludeTrainers: true });

    // A later tick finds nothing to send.
    expect(await campaigns.runDueCampaigns({ sender, now: lima(MONDAY, "12:10") })).toEqual({ campaigns: 0, sent: 0, failed: 0 });
    expect(sent).toHaveLength(2);

    const [history] = await campaigns.listCampaigns(actor);
    expect(history).toMatchObject({
      status: "sent",
      statusLabel: "Enviada",
      when: "hoy a las 12:00",
      audienceLabel: "Socios de San Miguel, sin entrenadores",
      canCancel: false,
    });
  });

  it("never sends now or schedules during the quiet hours", async () => {
    const { actor } = await gym();
    const { sender, sent } = fakeSender();
    vi.setSystemTime(lima(MONDAY, "21:30"));
    await expect(campaigns.createCampaign(actor, { ...draft, audience: { scope: "all" }, sendAt: null }, { sender })).rejects.toThrow(/De 21:00 a 07:00/);
    vi.setSystemTime(lima(MONDAY, "12:00"));
    await expect(
      campaigns.createCampaign(actor, { ...draft, audience: { scope: "all" }, sendAt: { date: TUESDAY, time: "06:30" } }, { sender }),
    ).rejects.toThrow(/entre las 07:00 y las 20:30/);
    expect(sent).toHaveLength(0);
    expect(await db.select().from(schema.pushCampaigns)).toHaveLength(0);
  });

  it("sends a scheduled campaign from the scheduler tick when it is due", async () => {
    const { actor, ana, beto } = await gym();
    const { sender, sent } = fakeSender();
    const scheduled = await campaigns.createCampaign(actor, { ...draft, audience: { scope: "all" }, sendAt: { date: TUESDAY, time: "10:00" } }, { sender });
    expect(scheduled).toMatchObject({ status: "scheduled" });
    expect((await campaignRow(scheduled.id)).scheduledFor.toISOString()).toBe("2026-12-15T15:00:00.000Z");
    expect(sent).toHaveLength(0);
    expect(await announcementsOf(scheduled.id)).toHaveLength(0);
    expect((await campaigns.listCampaigns(actor, { now: lima(MONDAY, "12:00") }))[0]).toMatchObject({
      status: "scheduled",
      when: "mañana a las 10:00",
      canCancel: true,
    });

    expect(await scheduler.runPushTick({ sender, now: lima(TUESDAY, "09:55") })).toMatchObject({ status: "ok", campaigns: 0 });
    const tick = await scheduler.runPushTick({ sender, now: lima(TUESDAY, "10:02") });
    expect(tick).toMatchObject({ status: "ok", campaigns: 1 });
    const promos = sent.filter((s) => s.payload.tag.startsWith("promotions:"));
    expect(promos.map((s) => s.endpoint).sort()).toEqual([ana, beto, await idOf("tito"), await idOf("dani"), await idOf("carla")].map(endpoint).sort());
    expect(await campaignRow(scheduled.id)).toMatchObject({ status: "sent", recipientCount: 7, sentCount: 5 });

    await scheduler.runPushTick({ sender, now: lima(TUESDAY, "10:07") });
    expect(sent.filter((s) => s.payload.tag.startsWith("promotions:"))).toHaveLength(5);
  });

  it("cancels a scheduled campaign, which then never goes out", async () => {
    const { actor } = await gym();
    const { sender, sent } = fakeSender();
    const scheduled = await campaigns.createCampaign(actor, { ...draft, audience: { scope: "all" }, sendAt: { date: MONDAY, time: "15:00" } }, { sender });
    await campaigns.cancelCampaign(actor, scheduled.id);
    expect(await campaignRow(scheduled.id)).toMatchObject({ status: "canceled" });
    await expect(campaigns.cancelCampaign(actor, scheduled.id)).rejects.toThrow(campaigns.NOT_CANCELABLE);
    await expect(campaigns.cancelCampaign(actor, "not-an-id")).rejects.toThrow(campaigns.NOT_CANCELABLE);
    expect(await campaigns.runDueCampaigns({ sender, now: lima(MONDAY, "15:01") })).toEqual({ campaigns: 0, sent: 0, failed: 0 });
    expect(sent).toHaveLength(0);
    expect(await announcementsOf(scheduled.id)).toHaveLength(0);

    // A sent one cannot be canceled either.
    const now = await campaigns.createCampaign(actor, { ...draft, audience: { scope: "all" }, sendAt: null }, { sender });
    await expect(campaigns.cancelCampaign(actor, now.id)).rejects.toThrow(campaigns.NOT_CANCELABLE);
  });

  it("expires a scheduled campaign the scheduler could not send in time", async () => {
    const { actor } = await gym();
    const { sender, sent } = fakeSender();
    const scheduled = await campaigns.createCampaign(actor, { ...draft, audience: { scope: "all" }, sendAt: { date: MONDAY, time: "13:00" } }, { sender });
    expect(await campaigns.runDueCampaigns({ sender, now: lima(MONDAY, "15:30") })).toEqual({ campaigns: 0, sent: 0, failed: 0 });
    expect(await campaignRow(scheduled.id)).toMatchObject({ status: "expired" });
    expect(sent).toHaveLength(0);
    expect((await campaigns.listCampaigns(actor))[0]).toMatchObject({ statusLabel: "No se envió", canCancel: false });
  });

  /** A campaign to everyone left `sending` at 11:00 after ana already got it (in the app and on her phone). */
  async function interrupted(admin: string, ana: string, counted: { sentCount?: number; failedCount?: number } = {}) {
    const [row] = await db
      .insert(schema.pushCampaigns)
      .values({
        createdBy: admin,
        ...draft,
        audience: { scope: "all", excludeTrainers: false },
        status: "sending",
        scheduledFor: lima(MONDAY, "11:00"),
        startedAt: lima(MONDAY, "11:00"),
        ...counted,
      })
      .returning();
    await db.insert(schema.notifications).values({ userId: ana, type: "announcement", entityId: row!.id });
    await db.insert(schema.pushLog).values({ userId: ana, kind: "promotions", dedupeKey: `campaign:${row!.id}` });
    return row!;
  }

  it("resumes an interrupted delivery without repeating anything", async () => {
    const { actor, admin, ana } = await gym();
    const { sender, sent } = fakeSender();
    const row = await interrupted(admin, ana, { sentCount: 1 });

    // Still running (started 5 minutes ago): left alone.
    expect(await campaigns.runDueCampaigns({ sender, now: lima(MONDAY, "11:05") })).toMatchObject({ campaigns: 0 });
    // The tick reports what it pushed itself; the history keeps the whole campaign.
    expect(await campaigns.runDueCampaigns({ sender, now: lima(MONDAY, "11:20") })).toMatchObject({ campaigns: 1, sent: 4 });
    expect(sent.map((s) => s.endpoint)).not.toContain(endpoint(ana));
    expect(await announcementsOf(row.id)).toHaveLength(7);
    expect(await campaignRow(row.id)).toMatchObject({ status: "sent", recipientCount: 7, sentCount: 5, failedCount: 0 });
    expect((await campaigns.listCampaigns(actor))[0]).toMatchObject({ status: "sent", recipientCount: 7, sentCount: 5, failedCount: 0 });
  });

  it("keeps accurate counts when the interruption came before the counts were stored", async () => {
    const { admin, ana } = await gym();
    const { sender } = fakeSender();
    // ana's push went out but the delivery stopped before adding it to the row.
    const lost = await interrupted(admin, ana);
    await campaigns.runDueCampaigns({ sender, now: lima(MONDAY, "11:20") });
    expect(await campaignRow(lost.id)).toMatchObject({ status: "sent", sentCount: 5, failedCount: 0 });

    // ana's push had failed (and was counted as failed): it stays failed, never counted as sent.
    await db.delete(schema.pushCampaigns);
    await db.delete(schema.pushLog);
    await db.delete(schema.notifications);
    const failed = await interrupted(admin, ana, { failedCount: 1 });
    await campaigns.runDueCampaigns({ sender, now: lima(MONDAY, "11:20") });
    expect(await campaignRow(failed.id)).toMatchObject({ status: "sent", sentCount: 4, failedCount: 1 });
  });

  it("leaves out members the membership gate blocks, in the live count and the delivery", async () => {
    gateway.setTntGatewayForTests({ kind: "test" } as unknown as import("@/server/tnt/port").TntGateway);
    const { actor, admin, ana, tito, dani, beto, carla } = await gym();
    // San Miguel: rosa (membership not current, blocked), tito is a trainer (bypass even if not current).
    const rosa = await user("rosa");
    await member(rosa, "San Miguel", { current: false });
    await db
      .update(schema.tntMembershipCache)
      .set({ summary: sql`jsonb_set(summary, '{membership,isCurrent}', 'false'::jsonb)` })
      .where(eq(schema.tntMembershipCache.userId, tito));
    // carla only had a link, now revoked: blocked.
    await db.insert(schema.tntMemberLinks).values({ userId: carla, tntMemberId: "old-carla", memberCode: "OLD", method: "email", revokedAt: lima("2026-12-01", "12:00") });

    // Everyone but rosa and carla (blocked); phones: ana, tito, dani, beto.
    expect(await campaigns.previewCampaignAudience(actor, { scope: "all" })).toEqual({ recipients: 6, phones: 4 });
    expect((await campaigns.listCampaignRecipients({ scope: "all", excludeTrainers: false })).sort()).toEqual(
      [admin, ana, await idOf("eva"), tito, dani, beto].sort(),
    );

    const { sender, sent } = fakeSender();
    const result = await campaigns.createCampaign(actor, { ...draft, audience: { scope: "all" }, sendAt: null }, { sender });
    expect(result).toMatchObject({ status: "sent", recipients: 6, sent: 4, failed: 0 });
    expect(sent.map((s) => s.endpoint).sort()).toEqual([ana, tito, dani, beto].map(endpoint).sort());
    for (const blocked of [rosa, carla]) expect((await notifications.listNotifications(blocked)).length).toBe(0);
    expect(await campaignRow(result.id)).toMatchObject({ recipientCount: 6, sentCount: 4 });
  });

  it("still reaches the app when phone pushes are off", async () => {
    const { actor } = await gym();
    const result = await campaigns.createCampaign(actor, { ...draft, audience: { scope: "all" }, sendAt: null }, { sender: null });
    expect(result).toMatchObject({ status: "sent", recipients: 7, sent: 0, failed: 0 });
    expect(await announcementsOf(result.id)).toHaveLength(7);
  });

  it("allows at most three campaigns per day (canceled ones do not count)", async () => {
    const { actor } = await gym();
    const { sender } = fakeSender();
    const all = { scope: "all" };
    await campaigns.createCampaign(actor, { ...draft, audience: all, sendAt: null }, { sender });
    const later = await campaigns.createCampaign(actor, { ...draft, audience: all, sendAt: { date: MONDAY, time: "18:00" } }, { sender });
    await campaigns.createCampaign(actor, { ...draft, audience: all, sendAt: { date: MONDAY, time: "19:00" } }, { sender });
    await expect(campaigns.createCampaign(actor, { ...draft, audience: all, sendAt: null }, { sender })).rejects.toThrow(DAILY_LIMIT_ERROR);
    await expect(campaigns.createCampaign(actor, { ...draft, audience: all, sendAt: { date: MONDAY, time: "20:00" } }, { sender })).rejects.toThrow(
      DAILY_LIMIT_ERROR,
    );
    // Another day has its own three.
    expect(await campaigns.createCampaign(actor, { ...draft, audience: all, sendAt: { date: TUESDAY, time: "09:00" } }, { sender })).toMatchObject({
      status: "scheduled",
    });
    expect(await campaigns.countCampaignsOn(MONDAY)).toBe(3);
    await campaigns.cancelCampaign(actor, later.id);
    expect(await campaigns.countCampaignsOn(MONDAY)).toBe(2);
    expect(await campaigns.createCampaign(actor, { ...draft, audience: all, sendAt: { date: MONDAY, time: "20:00" } }, { sender })).toMatchObject({
      status: "scheduled",
    });
  });

  it("rejects links outside the app and never adds personal data to the payload", async () => {
    const { actor } = await gym();
    const { sender, sent } = fakeSender();
    for (const url of ["https://example.com/promo", "//example.com", "javascript:alert(1)"]) {
      await expect(campaigns.createCampaign(actor, { ...draft, url, audience: { scope: "all" }, sendAt: null }, { sender })).rejects.toThrow(
        /sección de la app/,
      );
    }
    await campaigns.createCampaign(actor, { ...draft, audience: { scope: "all" }, sendAt: null }, { sender });
    expect(sent.length).toBeGreaterThan(0);
    expect(JSON.stringify(sent.map((s) => s.payload))).not.toMatch(/@example\.com|C-m-|gym-/);
  });

  async function idOf(username: string): Promise<string> {
    const [row] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.username, username));
    return row!.id;
  }
});
