/**
 * Custom notifications from the admins (Perfil → Administración → Notificaciones): promotions,
 * events and notices. Rules in domain/campaigns.ts. Every entry point checks `isAdmin` itself.
 *
 * A campaign is a push_campaigns row. "Enviar ahora" stores it as `sending` and delivers it in
 * the same request; "Programar" stores it as `scheduled` and the push scheduler tick
 * (scheduler.ts → runDueCampaigns) claims it once due. Delivering a campaign:
 * 1. lists its recipients: the audience (everyone, or the active TNT members of one district;
 *    optionally without active trainers) minus whoever turned "Promociones y eventos" off and
 *    the members the membership gate blocks (access.ts);
 * 2. creates an `announcement` in-app notification for each (one per person and campaign:
 *    a partial unique index, so a resumed delivery never repeats it);
 * 3. pushes it (kind "promotions", dedupe key = the campaign id) to their subscribed devices
 *    through deliverPushes (quiet hours, access, preference and dedupe again), adding each
 *    batch's sent / failed counts to the row as soon as the batch is done;
 * 4. marks it `sent` (see deliverCampaign for how a resumed delivery keeps its counts).
 * At most MAX_CAMPAIGNS_PER_DAY per app day (advisory lock: two admins at once cannot pass it).
 * Logs carry ids and counts only, never a title, body or anything personal.
 */
import { and, asc, count, desc, eq, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, type Db, type DbExecutor } from "@/db/client";
import {
  notificationPreferences,
  notifications,
  pushCampaigns,
  pushLog,
  pushSubscriptions,
  tntMemberLinks,
  tntMembershipCache,
  trainerProfiles,
  users,
  type PushCampaignAudienceJson,
  type PushCampaignRow,
} from "@/db/schema";
import {
  CAMPAIGN_STATUS_LABELS,
  campaignDraftError,
  campaignScheduleError,
  DAILY_LIMIT_ERROR,
  describeCampaignAudience,
  formatCampaignMoment,
  MAX_CAMPAIGNS_PER_DAY,
  normalizeCampaignDraft,
  parseCampaignAudience,
  sendNowError,
  type CampaignAudience,
  type CampaignStatus,
  type LocalDateTime,
} from "@/domain/campaigns";
import { districtLabel } from "@/domain/gymRankings";
import { appTimeZoneName, instantAt, nowTime, today } from "../clock";
import { UserFacingError } from "../errors";
import { pushAllowedFor } from "./access";
import { audienceFilter } from "./campaigns";
import type { PushSender } from "./sender";
import { sendToUsers } from "./service";

export const ADMIN_ONLY = "Solo un administrador puede enviar notificaciones.";
export const INVALID_AUDIENCE = "Elige a quién enviarla.";
export const NOT_CANCELABLE = "Esa notificación ya se envió o ya estaba cancelada.";
export const DELIVERY_RETRY = "Hubo un problema al enviarla. Se volverá a intentar sola en unos minutos.";

/** Advisory lock key of campaign creation (the daily limit check). */
export const CAMPAIGN_CREATE_LOCK = 7_311_302_033;
/** A scheduled campaign more than this late (server down) expires instead of going out late. */
export const CAMPAIGN_LATE_GRACE_MS = 2 * 60 * 60_000;
/** A `sending` campaign untouched this long was interrupted (deploy, crash): the tick resumes it. */
export const CAMPAIGN_STALE_SENDING_MS = 10 * 60_000;
/** Campaigns a single tick delivers at most. */
const CAMPAIGNS_PER_TICK = 5;
/** In-app notifications per insert. */
const INSERT_CHUNK = 1000;

type Actor = { id: string; isAdmin: boolean };

export interface CampaignDeps {
  db?: Db;
  /** undefined → the configured sender (null when push is off: in-app only). */
  sender?: PushSender | null;
  now?: Date;
}

function assertAdmin(actor: Actor): void {
  if (!actor.isAdmin) throw new UserFacingError(ADMIN_ONLY);
}

function audienceOf(input: unknown): CampaignAudience {
  const audience = parseCampaignAudience(input);
  if (!audience) throw new UserFacingError(INVALID_AUDIENCE);
  return audience;
}

const toJson = (a: CampaignAudience): PushCampaignAudienceJson =>
  a.scope === "all" ? { scope: "all", excludeTrainers: a.excludeTrainers } : { scope: "district", district: a.district, excludeTrainers: a.excludeTrainers };

const hasDevice = sql`exists (select 1 from ${pushSubscriptions} s where s.user_id = ${users.id})`;

/**
 * Who a campaign reaches: the audience, without trainers if asked, minus whoever turned promotions
 * off and the members the membership gate blocks (so the live count matches the delivery).
 */
function recipientsWhere(audience: CampaignAudience): SQL | undefined {
  return and(
    or(isNull(notificationPreferences.userId), eq(notificationPreferences.promotions, true)),
    pushAllowedFor(users.id),
    audienceFilter(audience.scope === "all" ? { scope: "all" } : { scope: "district", district: audience.district }),
    audience.excludeTrainers
      ? sql`not exists (select 1 from ${trainerProfiles} t where t.user_id = ${users.id} and t.revoked_at is null)`
      : undefined,
  );
}

/** Ids of the people a campaign to `audience` reaches (in the app; the phone push filters by device). */
export async function listCampaignRecipients(audience: CampaignAudience, db: DbExecutor = getDb()): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .leftJoin(notificationPreferences, eq(notificationPreferences.userId, users.id))
    .where(recipientsWhere(audience))
    .orderBy(asc(users.id));
  return rows.map((r) => r.id);
}

/** The live count of the form: people reached in the app, and how many of them have a phone subscribed. */
export async function previewCampaignAudience(
  actor: Actor,
  input: unknown,
  db: DbExecutor = getDb(),
): Promise<{ recipients: number; phones: number }> {
  assertAdmin(actor);
  const audience = audienceOf(input);
  const [row] = await db
    .select({
      recipients: sql<number>`count(*)::int`,
      phones: sql<number>`(count(*) filter (where ${hasDevice}))::int`,
    })
    .from(users)
    .leftJoin(notificationPreferences, eq(notificationPreferences.userId, users.id))
    .where(recipientsWhere(audience));
  return { recipients: row?.recipients ?? 0, phones: row?.phones ?? 0 };
}

export interface CampaignDistrict {
  /** As TNT gives it (the value sent back in the audience). */
  district: string;
  /** "San Miguel" */
  label: string;
  /** Members with an active TNT link whose home branch is there. */
  members: number;
}

/** The districts (sedes) members are in, for the audience picker. */
export async function listCampaignDistricts(actor: Actor, db: DbExecutor = getDb()): Promise<CampaignDistrict[]> {
  assertAdmin(actor);
  const rows = await db
    .select({
      district: sql<string>`min(${tntMembershipCache.homeGymDistrict})`,
      members: sql<number>`count(*)::int`,
    })
    .from(tntMembershipCache)
    .innerJoin(
      tntMemberLinks,
      and(
        eq(tntMemberLinks.userId, tntMembershipCache.userId),
        eq(tntMemberLinks.tntMemberId, tntMembershipCache.tntMemberId),
        isNull(tntMemberLinks.revokedAt),
      ),
    )
    .where(sql`coalesce(${tntMembershipCache.homeGymDistrictKey}, '') <> ''`)
    .groupBy(tntMembershipCache.homeGymDistrictKey)
    .orderBy(tntMembershipCache.homeGymDistrictKey);
  return rows.map((r) => ({ district: r.district.trim(), label: districtLabel(r.district) ?? r.district.trim(), members: r.members }));
}

/** Campaigns that count toward the daily limit on app day `day` (`YYYY-MM-DD`). */
export async function countCampaignsOn(day: string, db: DbExecutor = getDb()): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(pushCampaigns)
    .where(
      and(
        inArray(pushCampaigns.status, ["scheduled", "sending", "sent"]),
        sql`(${pushCampaigns.scheduledFor} at time zone ${appTimeZoneName()})::date = ${day}::date`,
      ),
    );
  return row?.n ?? 0;
}

export interface CampaignInput {
  title: string;
  body: string;
  /** App path opened on tap; empty → Hoy. */
  url?: string | null;
  audience: unknown;
  /** null → "Enviar ahora"; otherwise the moment (app time zone) to send it. */
  sendAt: LocalDateTime | null;
}

export type CampaignResult =
  | { status: "scheduled"; id: string; scheduledFor: Date }
  | { status: "sent"; id: string; recipients: number; sent: number; failed: number };

/**
 * Creates a campaign: validates it (text, link, audience, time, the daily limit), then sends it
 * now or leaves it scheduled. Throws UserFacingError for anything the admin can fix.
 */
export async function createCampaign(actor: Actor, input: CampaignInput, deps: CampaignDeps = {}): Promise<CampaignResult> {
  assertAdmin(actor);
  const draftError = campaignDraftError(input);
  if (draftError) throw new UserFacingError(draftError);
  const audience = audienceOf(input.audience);
  const now = deps.now ?? new Date();
  const nowLocal: LocalDateTime = { date: today(now), time: nowTime(now) };
  const sendAt = input.sendAt ? { date: String(input.sendAt.date ?? ""), time: String(input.sendAt.time ?? "") } : null;
  const timeError = sendAt ? campaignScheduleError(sendAt, nowLocal) : sendNowError(nowLocal.time);
  if (timeError) throw new UserFacingError(timeError);
  const scheduledFor = sendAt ? instantAt(sendAt.date, sendAt.time) : now;
  const day = sendAt?.date ?? nowLocal.date;
  const { title, body, url } = normalizeCampaignDraft(input);
  const db = deps.db ?? getDb();

  const row = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${CAMPAIGN_CREATE_LOCK}::bigint)`);
    if ((await countCampaignsOn(day, tx)) >= MAX_CAMPAIGNS_PER_DAY) throw new UserFacingError(DAILY_LIMIT_ERROR);
    const [inserted] = await tx
      .insert(pushCampaigns)
      .values({
        createdBy: actor.id,
        title,
        body,
        url,
        audience: toJson(audience),
        status: sendAt ? "scheduled" : "sending",
        scheduledFor,
        startedAt: sendAt ? null : now,
      })
      .returning();
    return inserted!;
  });
  if (sendAt) return { status: "scheduled", id: row.id, scheduledFor };
  const delivered = await deliverCampaign(row, { ...deps, db, now });
  if (!delivered) throw new UserFacingError(DELIVERY_RETRY);
  return { status: "sent", id: row.id, recipients: delivered.recipients, sent: delivered.sent, failed: delivered.failed };
}

/** Pushes of campaign `id` claimed in push_log so far (sent or failed: the claim comes right before the send). */
async function claimedPushes(db: DbExecutor, id: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(pushLog)
    .where(and(eq(pushLog.kind, "promotions"), eq(pushLog.dedupeKey, `campaign:${id}`)));
  return row?.n ?? 0;
}

/**
 * Delivers a claimed (`sending`) campaign: in-app notifications, phone pushes, counts. Returns
 * the campaign's stored totals and what this call pushed (`run`). Never throws: null when it
 * failed (left `sending`, the scheduler resumes it).
 *
 * Counts survive an interruption: each batch's sent / failed are added to the row as soon as it
 * is delivered, and a resumed delivery only adds what it pushes itself (the rest is skipped as
 * already sent by push_log). A batch cut off between its pushes and its count update is caught
 * at the end: sent is raised to the pushes claimed in push_log minus the failed ones.
 */
async function deliverCampaign(
  row: PushCampaignRow,
  deps: CampaignDeps & { db: Db; now: Date },
): Promise<{ recipients: number; sent: number; failed: number; run: { sent: number; failed: number } } | null> {
  const { db, now } = deps;
  try {
    const audience = parseCampaignAudience(row.audience);
    const ids = audience ? await listCampaignRecipients(audience, db) : [];
    for (let i = 0; i < ids.length; i += INSERT_CHUNK) {
      await db
        .insert(notifications)
        .values(ids.slice(i, i + INSERT_CHUNK).map((userId) => ({ userId, type: "announcement" as const, actorUserId: null, entityId: row.id })))
        .onConflictDoNothing();
    }
    const summary = await sendToUsers(
      ids,
      { kind: "promotions", dedupeKey: `campaign:${row.id}`, title: row.title, body: row.body, url: row.url },
      { db, sender: deps.sender, now },
      async (batch) => {
        if (!batch.sent && !batch.failed) return;
        await db
          .update(pushCampaigns)
          .set({ sentCount: sql`${pushCampaigns.sentCount} + ${batch.sent}`, failedCount: sql`${pushCampaigns.failedCount} + ${batch.failed}` })
          .where(eq(pushCampaigns.id, row.id));
      },
    );
    const claimed = await claimedPushes(db, row.id);
    const [stored] = await db
      .update(pushCampaigns)
      .set({
        status: "sent",
        sentAt: now,
        recipientCount: ids.length,
        sentCount: sql`greatest(${pushCampaigns.sentCount}, ${claimed}::int - ${pushCampaigns.failedCount})`,
      })
      .where(and(eq(pushCampaigns.id, row.id), eq(pushCampaigns.status, "sending")))
      .returning({ sentCount: pushCampaigns.sentCount, failedCount: pushCampaigns.failedCount });
    console.log(`[push] campaign ${row.id}: ${ids.length} recipients, ${summary.sent} pushed, ${summary.failed} failed`);
    return {
      recipients: ids.length,
      sent: stored?.sentCount ?? summary.sent,
      failed: stored?.failedCount ?? summary.failed,
      run: { sent: summary.sent, failed: summary.failed },
    };
  } catch (error) {
    // Left as `sending`: the scheduler resumes it after CAMPAIGN_STALE_SENDING_MS (nothing repeats).
    console.error(`[push] campaign ${row.id} delivery failed: ${error instanceof Error ? error.name : "unknown"}`);
    return null;
  }
}

/**
 * The scheduler's part (scheduler.ts, inside its advisory lock, outside the quiet hours):
 * expires campaigns too late to send, then claims and delivers the due ones (and resumes
 * interrupted ones). Never throws.
 */
export async function runDueCampaigns(deps: CampaignDeps = {}): Promise<{ campaigns: number; sent: number; failed: number }> {
  const db = deps.db ?? getDb();
  const now = deps.now ?? new Date();
  const total = { campaigns: 0, sent: 0, failed: 0 };
  try {
    await db
      .update(pushCampaigns)
      .set({ status: "expired" })
      .where(and(eq(pushCampaigns.status, "scheduled"), lt(pushCampaigns.scheduledFor, new Date(now.getTime() - CAMPAIGN_LATE_GRACE_MS))));
    const due = or(
      and(eq(pushCampaigns.status, "scheduled"), lte(pushCampaigns.scheduledFor, now)),
      and(eq(pushCampaigns.status, "sending"), lt(pushCampaigns.startedAt, new Date(now.getTime() - CAMPAIGN_STALE_SENDING_MS))),
    );
    const candidates = await db
      .select({ id: pushCampaigns.id })
      .from(pushCampaigns)
      .where(due)
      .orderBy(asc(pushCampaigns.scheduledFor))
      .limit(CAMPAIGNS_PER_TICK);
    for (const { id } of candidates) {
      // The claim is a conditional update: whoever flips it first delivers it.
      const [claimed] = await db
        .update(pushCampaigns)
        .set({ status: "sending", startedAt: now })
        .where(and(eq(pushCampaigns.id, id), due))
        .returning();
      if (!claimed) continue;
      const result = await deliverCampaign(claimed, { ...deps, db, now });
      if (!result) continue;
      total.campaigns += 1;
      total.sent += result.run.sent;
      total.failed += result.run.failed;
    }
  } catch (error) {
    console.error(`[push] campaign tick failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
  return total;
}

/** Cancels a scheduled campaign (one already sending or sent cannot be). */
export async function cancelCampaign(actor: Actor, campaignId: string, db: DbExecutor = getDb()): Promise<void> {
  assertAdmin(actor);
  if (!/^[0-9a-f-]{36}$/i.test(String(campaignId))) throw new UserFacingError(NOT_CANCELABLE);
  const updated = await db
    .update(pushCampaigns)
    .set({ status: "canceled", canceledAt: new Date() })
    .where(and(eq(pushCampaigns.id, campaignId), eq(pushCampaigns.status, "scheduled")))
    .returning({ id: pushCampaigns.id });
  if (!updated.length) throw new UserFacingError(NOT_CANCELABLE);
}

export interface CampaignView {
  id: string;
  title: string;
  body: string;
  url: string;
  audienceLabel: string;
  status: CampaignStatus;
  statusLabel: string;
  /** "hoy a las 10:00": when it was sent, or when it is (was) due. */
  when: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  canCancel: boolean;
}

/** The newest campaigns, for the history list. */
export async function listCampaigns(actor: Actor, options: { limit?: number; now?: Date; db?: DbExecutor } = {}): Promise<CampaignView[]> {
  assertAdmin(actor);
  const db = options.db ?? getDb();
  const todayStr = today(options.now ?? new Date());
  const rows = await db
    .select()
    .from(pushCampaigns)
    .orderBy(desc(pushCampaigns.scheduledFor), desc(pushCampaigns.createdAt))
    .limit(options.limit ?? 20);
  return rows.map((r) => {
    const at = r.sentAt ?? r.scheduledFor;
    const audience = parseCampaignAudience(r.audience);
    return {
      id: r.id,
      title: r.title,
      body: r.body,
      url: r.url,
      audienceLabel: audience ? describeCampaignAudience(audience) : "—",
      status: r.status,
      statusLabel: CAMPAIGN_STATUS_LABELS[r.status],
      when: formatCampaignMoment({ date: today(at), time: nowTime(at) }, todayStr),
      recipientCount: r.recipientCount,
      sentCount: r.sentCount,
      failedCount: r.failedCount,
      canCancel: r.status === "scheduled",
    };
  });
}
