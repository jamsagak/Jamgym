/**
 * SQL of Web Push: subscriptions, preferences and the push log. Every read takes a list of
 * people and answers in one query (the scheduler and campaigns work in batches).
 */
import { and, count, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { notificationPreferences, pushLog, pushSubscriptions } from "@/db/schema";
import { DEFAULT_PUSH_PREFERENCES, SCHEDULED_PUSH_KINDS, type PushPreferences } from "@/domain/push";
import { appTimeZoneName } from "../clock";
import type { PushTarget } from "./sender";

/** A device subscribed to pushes. */
export interface StoredSubscription extends PushTarget {
  id: string;
  userId: string;
}

/** Longest user agent kept (only to tell devices apart). */
const USER_AGENT_MAX = 120;

/**
 * Stores the device's subscription for `userId`. The endpoint is unique per device: a device
 * that was subscribed under another account now belongs to the person signed in on it.
 */
export async function upsertSubscription(
  db: DbExecutor,
  userId: string,
  target: PushTarget,
  userAgent: string | null,
): Promise<void> {
  const ua = userAgent ? userAgent.slice(0, USER_AGENT_MAX) : null;
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: target.endpoint, p256dh: target.p256dh, auth: target.auth, userAgent: ua })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, p256dh: target.p256dh, auth: target.auth, userAgent: ua, failureCount: 0 },
    });
}

/** Removes the person's subscription with `endpoint` (another person's is left alone). */
export async function deleteSubscription(db: DbExecutor, userId: string, endpoint: string): Promise<boolean> {
  const rows = await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)))
    .returning({ id: pushSubscriptions.id });
  return rows.length > 0;
}

/** Whether `endpoint` is stored for `userId`. */
export async function hasSubscription(db: DbExecutor, userId: string, endpoint: string): Promise<boolean> {
  const [row] = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)))
    .limit(1);
  return Boolean(row);
}

/** Every subscription of `userIds`, grouped by user. */
export async function subscriptionsOf(db: DbExecutor, userIds: readonly string[]): Promise<Map<string, StoredSubscription[]>> {
  const result = new Map<string, StoredSubscription[]>();
  if (!userIds.length) return result;
  const rows = await db
    .select({
      id: pushSubscriptions.id,
      userId: pushSubscriptions.userId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .where(inArray(pushSubscriptions.userId, [...userIds]));
  for (const r of rows) {
    const list = result.get(r.userId);
    if (list) list.push(r);
    else result.set(r.userId, [r]);
  }
  return result;
}

const preferenceColumns = {
  userId: notificationPreferences.userId,
  trainingReminder: notificationPreferences.trainingReminder,
  streakRisk: notificationPreferences.streakRisk,
  weeklyGoal: notificationPreferences.weeklyGoal,
  social: notificationPreferences.social,
  motivation: notificationPreferences.motivation,
  promotions: notificationPreferences.promotions,
  morningTime: notificationPreferences.morningTime,
};

/** Preferences of each of `userIds` (defaults for people without a row). */
export async function preferencesOf(db: DbExecutor, userIds: readonly string[]): Promise<Map<string, PushPreferences>> {
  const result = new Map<string, PushPreferences>(userIds.map((id) => [id, { ...DEFAULT_PUSH_PREFERENCES }]));
  if (!userIds.length) return result;
  const rows = await db.select(preferenceColumns).from(notificationPreferences).where(inArray(notificationPreferences.userId, [...userIds]));
  for (const { userId, ...prefs } of rows) result.set(userId, prefs);
  return result;
}

/** Saves the person's preferences (creates the row on the first change). */
export async function savePreferences(db: DbExecutor, userId: string, prefs: PushPreferences): Promise<void> {
  await db
    .insert(notificationPreferences)
    .values({ userId, ...prefs, updatedAt: new Date() })
    .onConflictDoUpdate({ target: notificationPreferences.userId, set: { ...prefs, updatedAt: new Date() } });
}

/** Start of the app day `date` as a timestamptz expression (local midnight in the app time zone). */
const startOfAppDay = (date: string) => sql`(${date}::date::timestamp at time zone ${appTimeZoneName()}::text)`;

/** Automatic reminders (SCHEDULED_PUSH_KINDS) pushed to each of `userIds` on app day `date`. */
export async function scheduledCountsOn(db: DbExecutor, userIds: readonly string[], date: string): Promise<Map<string, number>> {
  if (!userIds.length) return new Map();
  const rows = await db
    .select({ userId: pushLog.userId, n: count() })
    .from(pushLog)
    .where(
      and(
        inArray(pushLog.userId, [...userIds]),
        inArray(pushLog.kind, [...SCHEDULED_PUSH_KINDS]),
        gte(pushLog.sentAt, startOfAppDay(date)),
      ),
    )
    .groupBy(pushLog.userId);
  return new Map(rows.map((r) => [r.userId, r.n]));
}

/** `${kind}:${dedupeKey}` of everything pushed to each of `userIds` since `since`. */
export async function sentKeysSince(db: DbExecutor, userIds: readonly string[], since: Date): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  if (!userIds.length) return result;
  const rows = await db
    .select({ userId: pushLog.userId, kind: pushLog.kind, dedupeKey: pushLog.dedupeKey })
    .from(pushLog)
    .where(and(inArray(pushLog.userId, [...userIds]), gte(pushLog.sentAt, since)));
  for (const r of rows) {
    const key = `${r.kind}:${r.dedupeKey}`;
    const set = result.get(r.userId);
    if (set) set.add(key);
    else result.set(r.userId, new Set([key]));
  }
  return result;
}

/**
 * Records the pushes about to be sent; the ones already in the log (same person, kind and
 * dedupe key) are left out. Returns the `${userId}|${kind}|${dedupeKey}` that were claimed.
 */
export async function claimPushes(
  db: DbExecutor,
  rows: ReadonlyArray<{ userId: string; kind: string; dedupeKey: string }>,
  sentAt: Date,
): Promise<Set<string>> {
  if (!rows.length) return new Set();
  const claimed = await db
    .insert(pushLog)
    .values(rows.map((r) => ({ ...r, sentAt })))
    .onConflictDoNothing()
    .returning({ userId: pushLog.userId, kind: pushLog.kind, dedupeKey: pushLog.dedupeKey });
  return new Set(claimed.map((r) => `${r.userId}|${r.kind}|${r.dedupeKey}`));
}

/** Subscriptions removed after this many failed deliveries in a row (other than 404/410). */
export const MAX_SUBSCRIPTION_FAILURES = 10;

/** Applies delivery results: successes reset the failures, gone ones are deleted, errors count up. */
export async function recordDeliveries(
  db: DbExecutor,
  result: { ok: string[]; gone: string[]; failed: string[] },
  now: Date,
): Promise<void> {
  if (result.ok.length) {
    await db.update(pushSubscriptions).set({ lastSuccessAt: now, failureCount: 0 }).where(inArray(pushSubscriptions.id, result.ok));
  }
  if (result.gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, result.gone));
  if (result.failed.length) {
    await db
      .update(pushSubscriptions)
      .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
      .where(inArray(pushSubscriptions.id, result.failed));
    await db
      .delete(pushSubscriptions)
      .where(and(inArray(pushSubscriptions.id, result.failed), gte(pushSubscriptions.failureCount, MAX_SUBSCRIPTION_FAILURES)));
  }
}

/** Push log rows are kept this long (dedupe keys are at most a week old). */
export const PUSH_LOG_RETENTION_DAYS = 90;

/** Deletes push log rows older than PUSH_LOG_RETENTION_DAYS (indexed on sent_at). */
export async function prunePushLog(db: DbExecutor, now: Date): Promise<void> {
  await db.delete(pushLog).where(lt(pushLog.sentAt, new Date(now.getTime() - PUSH_LOG_RETENTION_DAYS * 86_400_000)));
}
