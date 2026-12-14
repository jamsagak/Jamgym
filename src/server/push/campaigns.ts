/**
 * Campaign pushes from the admin panel (kind "promotions": promotions, events, notices). The
 * audience is always people with at least one subscribed device who did not turn
 * "Promociones y eventos" off and whom the membership gate does not block (access.ts); on top of that it can be narrowed to TNT-linked members, the
 * members of one district (sede) or an explicit list. Campaigns respect the quiet hours and the
 * dedupe key (the campaign id: sending the same campaign again never repeats it to anyone) but
 * not the daily cap of automatic reminders. Authorization (admins only) is the caller's job.
 */
import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { notificationPreferences, pushSubscriptions, tntMemberLinks, tntMembershipCache, users } from "@/db/schema";
import { PUSH_BODY_MAX, PUSH_TITLE_MAX, safePushUrl } from "@/domain/push";
import { UserFacingError } from "../errors";
import { pushAllowedFor } from "./access";
import { sendToUsers, type PushDeps, type PushSummary } from "./service";

export type PushAudience =
  /** Everyone subscribed. */
  | { scope: "all" }
  /** Members with an active TNT link. */
  | { scope: "tnt_linked" }
  /** Members whose home branch is in `district` (same rule as "Tu sede": normalized district). */
  | { scope: "district"; district: string }
  /** These people only (still filtered by subscription and preference). */
  | { scope: "users"; userIds: string[] };

/** The extra condition of each audience on `users.id` (also used by adminCampaigns.ts). */
export function audienceFilter(audience: PushAudience): SQL | undefined {
  const activeLink = sql`exists (select 1 from ${tntMemberLinks} l where l.user_id = ${users.id} and l.revoked_at is null)`;
  switch (audience.scope) {
    case "all":
      return undefined;
    case "tnt_linked":
      return activeLink;
    case "district":
      return sql`exists (
        select 1 from ${tntMembershipCache} c
        join ${tntMemberLinks} l on l.user_id = c.user_id and l.tnt_member_id = c.tnt_member_id and l.revoked_at is null
        where c.user_id = ${users.id} and c.home_gym_district_key = lower(btrim(${audience.district}::text))
      )`;
    case "users":
      return audience.userIds.length ? inArray(users.id, audience.userIds) : sql`false`;
  }
}

/** Ids of the people a campaign to `audience` would reach (subscribed, promotions allowed, not blocked). */
export async function listPushAudience(audience: PushAudience, db: DbExecutor = getDb()): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .leftJoin(notificationPreferences, eq(notificationPreferences.userId, users.id))
    .where(
      and(
        sql`exists (select 1 from ${pushSubscriptions} s where s.user_id = ${users.id})`,
        or(isNull(notificationPreferences.userId), eq(notificationPreferences.promotions, true)),
        audienceFilter(audience),
        pushAllowedFor(users.id),
      ),
    );
  return rows.map((r) => r.id);
}

/** How many people a campaign to `audience` would reach. */
export async function countPushAudience(audience: PushAudience, db: DbExecutor = getDb()): Promise<number> {
  return (await listPushAudience(audience, db)).length;
}

/** A campaign as the admin writes it. */
export interface CampaignMessage {
  /** Unique per campaign (e.g. its row id): the dedupe key. */
  campaignId: string;
  title: string;
  body: string;
  /** App path opened on tap (default "/"). */
  url?: string;
}

/** Why a campaign cannot be sent as written (Spanish, for the admin form), or null when valid. */
export function campaignError(message: Pick<CampaignMessage, "title" | "body" | "url">): string | null {
  const title = message.title?.trim() ?? "";
  const body = message.body?.trim() ?? "";
  if (!title) return "Escribe un título.";
  if (title.length > PUSH_TITLE_MAX) return `El título puede tener hasta ${PUSH_TITLE_MAX} caracteres.`;
  if (!body) return "Escribe el mensaje.";
  if (body.length > PUSH_BODY_MAX) return `El mensaje puede tener hasta ${PUSH_BODY_MAX} caracteres.`;
  if (message.url && safePushUrl(message.url) !== message.url) return "El enlace debe ser una sección de la app (empieza con /).";
  return null;
}

/**
 * Sends a campaign to `audience`. Throws only for an invalid message (UserFacingError, see campaignError);
 * delivery problems are counted in the summary. `audience` in the result = people targeted.
 */
export async function sendCampaign(
  message: CampaignMessage,
  audience: PushAudience,
  deps: PushDeps = {},
): Promise<PushSummary & { audience: number }> {
  const error = campaignError(message);
  if (error) throw new UserFacingError(error);
  if (!message.campaignId) throw new Error("campaignId is required");
  const ids = await listPushAudience(audience, deps.db ?? getDb());
  const summary = await sendToUsers(
    ids,
    { kind: "promotions", dedupeKey: `campaign:${message.campaignId}`, title: message.title.trim(), body: message.body.trim(), url: message.url || "/" },
    deps,
  );
  return { ...summary, audience: ids.length };
}
