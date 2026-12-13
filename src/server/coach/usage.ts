/**
 * Cost control for the AI coach (the owner pays for every call): the coach entitlement
 * (users.coach_access, domain/coachEntitlement.ts) can turn it off per user, members get
 * COACH_DAILY_LIMIT messages per day (app time zone) and daily / monthly spend caps
 * estimated from coach_usage_events (domain/coachQuota.ts). Admins are unlimited unless
 * COACH_CAPS_INCLUDE_ADMINS says otherwise.
 *
 * reserveCoachTurn checks the quota and saves the user's message (the reserved slot) in
 * one transaction under a per-user advisory lock, so parallel requests cannot exceed it.
 */
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { brand } from "@/brand";
import { getDb, type DbExecutor } from "@/db/client";
import { chatMessages, coachUsageEvents } from "@/db/schema";
import { coachQuotaMessage, evaluateCoachQuota, type CoachCaps, type CoachQuotaRefusal, type CoachQuotaUsage } from "@/domain/coachQuota";
import { coachCaps } from "@/lib/auth";
import { appTimeZoneName, today } from "../clock";
import { coachEntitled, type AppUser } from "../users/service";

export const COACH_OFF_FOR_USER_MESSAGE = `${brand.coachName} es premium y no está activado en tu cuenta. Puedes seguir registrando entrenamientos y viendo tus recomendaciones desde la app.`;

/**
 * A turn whose user message has no reply yet counts as running for this long (the chat
 * route's maxDuration is 120 s). A turn that died without replying frees itself after it.
 */
export const TURN_IN_FLIGHT_MS = 130_000;

export type CoachAccess =
  | { allowed: true; remaining: number | null }
  | { allowed: false; reason: "disabled" | CoachQuotaRefusal; message: string };

export type CoachReservation =
  | { allowed: true; remaining: number | null; messageId: string }
  | { allowed: false; reason: "disabled" | CoachQuotaRefusal; message: string };

/** Today's messages, today's and this month's estimated spend, and whether a turn is still running. */
async function loadQuotaUsage(db: DbExecutor, userId: string, now: Date): Promise<CoachQuotaUsage> {
  const date = today(now);
  const tz = appTimeZoneName();
  // 32 days covers the whole calendar month in any time zone.
  const since = new Date(now.getTime() - 32 * 24 * 3600 * 1000);
  const local = sql`(${coachUsageEvents.createdAt} at time zone ${tz})`;
  const [spend] = await db
    .select({
      today: sql<number>`coalesce(sum(${coachUsageEvents.estimatedCostUsd}) filter (where (${local})::date = ${date}::date), 0)`.mapWith(Number),
      month: sql<number>`coalesce(sum(${coachUsageEvents.estimatedCostUsd}) filter (where to_char(${local}, 'YYYY-MM') = ${date.slice(0, 7)}), 0)`.mapWith(
        Number,
      ),
    })
    .from(coachUsageEvents)
    .where(and(eq(coachUsageEvents.userId, userId), gte(coachUsageEvents.createdAt, since)));

  const msgLocal = sql`(${chatMessages.createdAt} at time zone ${tz})`;
  const [messages] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.userId, userId),
        eq(chatMessages.role, "user"),
        // A 2-day window keeps the index useful; the filter keeps today's (app time zone).
        gte(chatMessages.createdAt, new Date(now.getTime() - 48 * 3600 * 1000)),
        sql`(${msgLocal})::date = ${date}::date`,
      ),
    );

  const [latest] = await db
    .select({ role: chatMessages.role, createdAt: chatMessages.createdAt })
    .from(chatMessages)
    .where(eq(chatMessages.userId, userId))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(1);
  const turnInFlight = latest?.role === "user" && now.getTime() - latest.createdAt.getTime() < TURN_IN_FLIGHT_MS;

  return { messagesToday: messages?.count ?? 0, spentTodayUsd: spend?.today ?? 0, spentMonthUsd: spend?.month ?? 0, turnInFlight };
}

async function evaluate(db: DbExecutor, user: AppUser, now: Date, caps: CoachCaps): Promise<CoachAccess> {
  if (!coachEntitled(user)) return { allowed: false, reason: "disabled", message: COACH_OFF_FOR_USER_MESSAGE };
  const decision = evaluateCoachQuota(user.isAdmin, await loadQuotaUsage(db, user.id, now), caps);
  if (decision.allowed) return decision;
  return { allowed: false, reason: decision.reason, message: coachQuotaMessage(decision.reason, caps, brand.coachName) };
}

/** Whether `user` may send one more message to the coach right now (read-only; the chat route uses reserveCoachTurn). */
export async function checkCoachAccess(user: AppUser, now: Date = new Date()): Promise<CoachAccess> {
  return evaluate(getDb(), user, now, coachCaps());
}

/**
 * Atomically checks the quota and, when it allows the turn, saves the user's message,
 * which takes the slot (the coach then runs with `userMessageId`). Runs under a per-user
 * transaction lock, so a second parallel request waits and then sees the first one.
 */
export async function reserveCoachTurn(user: AppUser, message: string, now: Date = new Date()): Promise<CoachReservation> {
  const caps = coachCaps();
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`coach:${user.id}`}))`);
    const access = await evaluate(tx, user, now, caps);
    if (!access.allowed) return access;
    const [row] = await tx
      .insert(chatMessages)
      // Database time, like every other chat message, so the history order stays exact.
      .values({ userId: user.id, role: "user", content: message })
      .returning({ id: chatMessages.id });
    if (!row) throw new Error("Chat insert returned no row");
    return { ...access, messageId: row.id };
  });
}
