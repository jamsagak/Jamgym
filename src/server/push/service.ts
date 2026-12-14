/**
 * Web Push delivery and the person's own settings. Every push goes through deliverPushes, which
 * applies, in order: push configured, quiet hours (21:00–07:00 app time, nothing at night: the
 * in-app notification is still there; only the door-scan welcome, kind "access", is exempt), app access (members the membership gate blocks get no
 * pushes, see access.ts), the person's preference for the kind, at least one subscribed device, the daily cap of automatic reminders (domain/push.ts) and the dedupe key
 * (push_log). Devices the push service reports gone (404/410) are deleted; other failures count
 * up until the device is dropped.
 *
 * Never throws into callers: a push is a courtesy on top of what the app already shows. Logs
 * carry only counts and error codes, never a title, body, endpoint or personal data.
 */
import { getDb, type DbExecutor } from "@/db/client";
import {
  allowsKind,
  isQuietHours,
  respectsQuietHours,
  isScheduledPushKind,
  isValidMorningTime,
  MAX_SCHEDULED_PUSHES_PER_DAY,
  PREFERENCE_OF_KIND,
  pushPayload,
  type PushKind,
  type PushMessage,
  type PushPreferences,
} from "@/domain/push";
import { nowTime, today } from "../clock";
import { UserFacingError } from "../errors";
import { pushBlockedUsers } from "./access";
import {
  claimPushes,
  deleteSubscription,
  hasSubscription,
  preferencesOf,
  recordDeliveries,
  savePreferences,
  scheduledCountsOn,
  subscriptionsOf,
  upsertSubscription,
  type StoredSubscription,
} from "./repository";
import { getPushSender, type PushSender, type PushTarget } from "./sender";

/** Optional collaborators (tests inject a fake sender, a fixed clock or a transaction). */
export interface PushDeps {
  db?: DbExecutor;
  /** undefined → the configured sender (null when push is off). */
  sender?: PushSender | null;
  now?: Date;
}

export type PushSkipReason = "disabled" | "quiet_hours" | "membership" | "preference" | "no_subscription" | "daily_cap" | "duplicate";

export type PushOutcome =
  | { userId: string; status: "sent"; devices: number }
  /** Claimed in the log but no device accepted it. */
  | { userId: string; status: "failed" }
  | { userId: string; status: "skipped"; reason: PushSkipReason };

/** Parallel deliveries to the push services. */
const SEND_CONCURRENCY = 8;

async function runPool<T>(items: readonly T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await task(item);
    }
  });
  await Promise.all(workers);
}

const claimKey = (userId: string, message: PushMessage) => `${userId}|${message.kind}|${message.dedupeKey}`;

/**
 * Sends each `{ userId, message }` (see the module rules). One query each for app access,
 * preferences, devices, the daily cap and the log, whatever the number of people. Never throws.
 */
export async function deliverPushes(
  items: ReadonlyArray<{ userId: string; message: PushMessage }>,
  deps: PushDeps = {},
): Promise<PushOutcome[]> {
  const skipAll = (reason: PushSkipReason): PushOutcome[] => items.map(({ userId }) => ({ userId, status: "skipped", reason }));
  if (!items.length) return [];
  const sender = deps.sender !== undefined ? deps.sender : getPushSender();
  if (!sender) return skipAll("disabled");
  const now = deps.now ?? new Date();
  const quiet = isQuietHours(nowTime(now));
  if (quiet && items.every((i) => respectsQuietHours(i.message.kind))) return skipAll("quiet_hours");
  const db = deps.db ?? getDb();
  try {
    const userIds = [...new Set(items.map((i) => i.userId))];
    const anyScheduled = items.some((i) => isScheduledPushKind(i.message.kind));
    const [blocked, prefs, devices, counts] = await Promise.all([
      pushBlockedUsers(db, userIds, now),
      preferencesOf(db, userIds),
      subscriptionsOf(db, userIds),
      anyScheduled ? scheduledCountsOn(db, userIds, today(now)) : Promise.resolve(new Map<string, number>()),
    ]);

    const outcomes: PushOutcome[] = new Array(items.length);
    const toClaim: Array<{ index: number; userId: string; message: PushMessage; devices: StoredSubscription[] }> = [];
    const taken = new Map(counts);
    const seen = new Set<string>();
    items.forEach(({ userId, message }, index) => {
      // The same push twice in one call: only the first one counts.
      if (seen.has(claimKey(userId, message))) return (outcomes[index] = { userId, status: "skipped", reason: "duplicate" });
      seen.add(claimKey(userId, message));
      if (quiet && respectsQuietHours(message.kind)) return (outcomes[index] = { userId, status: "skipped", reason: "quiet_hours" });
      if (blocked.has(userId)) return (outcomes[index] = { userId, status: "skipped", reason: "membership" });
      if (!allowsKind(prefs.get(userId)!, message.kind)) return (outcomes[index] = { userId, status: "skipped", reason: "preference" });
      const list = devices.get(userId);
      if (!list?.length) return (outcomes[index] = { userId, status: "skipped", reason: "no_subscription" });
      if (isScheduledPushKind(message.kind)) {
        const used = taken.get(userId) ?? 0;
        if (used >= MAX_SCHEDULED_PUSHES_PER_DAY) return (outcomes[index] = { userId, status: "skipped", reason: "daily_cap" });
        taken.set(userId, used + 1);
      }
      toClaim.push({ index, userId, message, devices: list });
    });

    const claimed = await claimPushes(
      db,
      toClaim.map(({ userId, message }) => ({ userId, kind: message.kind, dedupeKey: message.dedupeKey })),
      now,
    );
    const sends: Array<{ index: number; userId: string; payload: string; device: StoredSubscription }> = [];
    for (const c of toClaim) {
      if (!claimed.has(claimKey(c.userId, c.message))) {
        outcomes[c.index] = { userId: c.userId, status: "skipped", reason: "duplicate" };
        continue;
      }
      const payload = pushPayload(c.message);
      for (const device of c.devices) sends.push({ index: c.index, userId: c.userId, payload, device });
    }

    const delivered = new Map<number, number>();
    const result = { ok: new Set<string>(), gone: new Set<string>(), failed: new Set<string>() };
    const codes = new Map<string, number>();
    await runPool(sends, SEND_CONCURRENCY, async ({ index, payload, device }) => {
      let delivery;
      try {
        delivery = await sender.send(device, payload);
      } catch {
        delivery = { status: "error" as const, statusCode: null };
      }
      if (delivery.status === "ok") {
        result.ok.add(device.id);
        delivered.set(index, (delivered.get(index) ?? 0) + 1);
      } else if (delivery.status === "gone") {
        result.gone.add(device.id);
      } else {
        result.failed.add(device.id);
        const code = String(delivery.statusCode ?? "network");
        codes.set(code, (codes.get(code) ?? 0) + 1);
      }
    });
    // A device both delivered and failed (two pushes in one batch) keeps the success.
    for (const id of result.ok) result.failed.delete(id);
    await recordDeliveries(db, { ok: [...result.ok], gone: [...result.gone], failed: [...result.failed] }, now);
    if (codes.size) console.warn(`[push] deliveries failed: ${[...codes].map(([c, n]) => `${c}×${n}`).join(", ")}`);

    for (const c of toClaim) {
      if (outcomes[c.index]) continue;
      const n = delivered.get(c.index) ?? 0;
      outcomes[c.index] = n > 0 ? { userId: c.userId, status: "sent", devices: n } : { userId: c.userId, status: "failed" };
    }
    return outcomes;
  } catch (error) {
    console.error(`[push] delivery error: ${error instanceof Error ? error.name : "unknown"}`);
    return items.map(({ userId }) => ({ userId, status: "failed" }));
  }
}

/** Sends one push to one person (see deliverPushes). Never throws. */
export async function sendToUser(userId: string, message: PushMessage, deps: PushDeps = {}): Promise<PushOutcome> {
  const [outcome] = await deliverPushes([{ userId, message }], deps);
  return outcome!;
}

/** Totals of a push sent to many people. */
export interface PushSummary {
  sent: number;
  failed: number;
  skipped: Partial<Record<PushSkipReason, number>>;
}

export function summarizeOutcomes(outcomes: readonly PushOutcome[]): PushSummary {
  const summary: PushSummary = { sent: 0, failed: 0, skipped: {} };
  for (const o of outcomes) {
    if (o.status === "sent") summary.sent += 1;
    else if (o.status === "failed") summary.failed += 1;
    else summary.skipped[o.reason] = (summary.skipped[o.reason] ?? 0) + 1;
  }
  return summary;
}

/** People per delivery batch when one message goes to many. */
const AUDIENCE_BATCH = 500;

/**
 * Sends the same push to each of `userIds` (batches of AUDIENCE_BATCH). `onBatch` gets each
 * batch's totals as soon as it is delivered (campaigns store their counts as they go). Never
 * throws, except what `onBatch` throws.
 */
export async function sendToUsers(
  userIds: readonly string[],
  message: PushMessage,
  deps: PushDeps = {},
  onBatch?: (batch: PushSummary) => Promise<void>,
): Promise<PushSummary> {
  const ids = [...new Set(userIds)];
  const outcomes: PushOutcome[] = [];
  for (let i = 0; i < ids.length; i += AUDIENCE_BATCH) {
    const batch = await deliverPushes(ids.slice(i, i + AUDIENCE_BATCH).map((userId) => ({ userId, message })), deps);
    outcomes.push(...batch);
    if (onBatch) await onBatch(summarizeOutcomes(batch));
  }
  return summarizeOutcomes(outcomes);
}

// ---------------------------------------------------------------------------
// The person's own devices and preferences (Perfil, Notificaciones → Ajustes, the opt-in card)
// ---------------------------------------------------------------------------

/** A PushSubscription as the browser serializes it (`subscription.toJSON()`). */
export interface BrowserSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

const KEY_RE = /^[A-Za-z0-9_-]+={0,2}$/;

/** The subscription, validated (https endpoint, base64url keys of sane length), or null. */
export function parseBrowserSubscription(value: unknown): PushTarget | null {
  if (!value || typeof value !== "object") return null;
  const { endpoint, keys } = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof endpoint !== "string" || endpoint.length > 1024) return null;
  try {
    if (new URL(endpoint).protocol !== "https:") return null;
  } catch {
    return null;
  }
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (!KEY_RE.test(p256dh) || p256dh.length < 40 || p256dh.length > 200) return null;
  if (!KEY_RE.test(auth) || auth.length < 8 || auth.length > 100) return null;
  return { endpoint, p256dh, auth };
}

export const INVALID_SUBSCRIPTION = "No se pudo activar en este teléfono. Inténtalo de nuevo.";

/** Stores this device's subscription for the person (replacing `previousEndpoint` when the browser rotated it). */
export async function subscribeDevice(
  userId: string,
  subscription: unknown,
  options: { userAgent?: string | null; previousEndpoint?: string | null } = {},
  db: DbExecutor = getDb(),
): Promise<void> {
  const target = parseBrowserSubscription(subscription);
  if (!target) throw new UserFacingError(INVALID_SUBSCRIPTION);
  if (options.previousEndpoint && options.previousEndpoint !== target.endpoint) {
    await deleteSubscription(db, userId, String(options.previousEndpoint));
  }
  await upsertSubscription(db, userId, target, options.userAgent ?? null);
}

/** Removes this device's subscription (turning pushes off here). */
export async function unsubscribeDevice(userId: string, endpoint: unknown, db: DbExecutor = getDb()): Promise<void> {
  if (typeof endpoint !== "string" || !endpoint) return;
  await deleteSubscription(db, userId, endpoint);
}

/** Whether this device (by its endpoint) is subscribed for the person. */
export async function isDeviceSubscribed(userId: string, endpoint: unknown, db: DbExecutor = getDb()): Promise<boolean> {
  if (typeof endpoint !== "string" || !endpoint) return false;
  return hasSubscription(db, userId, endpoint);
}

export async function getPushPreferences(userId: string, db: DbExecutor = getDb()): Promise<PushPreferences> {
  return (await preferencesOf(db, [userId])).get(userId)!;
}

export const INVALID_MORNING_TIME = "Elige una hora entre las 07:00 y las 12:00.";

/**
 * Changes some of the person's preferences (unknown keys are ignored, `promotions` included: gym
 * promotions and events cannot be turned off). Returns the saved preferences.
 */
export async function updatePushPreferences(userId: string, patch: unknown, db: DbExecutor = getDb()): Promise<PushPreferences> {
  const current = await getPushPreferences(userId, db);
  const next: PushPreferences = { ...current };
  const input = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
  for (const key of Object.values(PREFERENCE_OF_KIND)) {
    if (key in input) {
      if (typeof input[key] !== "boolean") throw new UserFacingError("Ajuste no válido.");
      next[key] = input[key];
    }
  }
  if ("morningTime" in input) {
    if (!isValidMorningTime(input.morningTime)) throw new UserFacingError(INVALID_MORNING_TIME);
    next.morningTime = input.morningTime;
  }
  await savePreferences(db, userId, next);
  return next;
}

export type { PushKind, PushMessage };
