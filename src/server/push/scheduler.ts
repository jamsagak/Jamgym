/**
 * The push scheduler: runs inside the app's single container (started by src/instrumentation.ts)
 * every PUSH_TICK_MS. Each tick, outside the quiet hours:
 * 1. takes a Postgres transaction-level advisory lock (pg_try_advisory_xact_lock): an overlapping
 *    tick, or a second instance during a deploy, skips instead of sending twice (push_log's unique
 *    key is the second guard);
 * 2. sends the admin campaigns that are due (adminCampaigns.ts runDueCampaigns);
 * 3. walks the people with a subscribed device in batches (keyset by user id), leaving out the
 *    members the membership gate blocks (access.ts), works out which
 *    reminders are due for each (domain/pushSchedule.ts dueSlots), reads the facts of just those
 *    reminders for the whole batch (facts.ts) and plans the pushes (planScheduledPushes);
 * 4. sends them through deliverPushes (preferences, quiet hours, cap and dedupe again);
 * 5. prunes old push_log rows.
 * Off when Web Push is not configured, in tests, or with PUSH_SCHEDULER=off.
 */
import { and, asc, gt, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { pushSubscriptions } from "@/db/schema";
import { isQuietHours, type PushMessage } from "@/domain/push";
import { dueSlots, planScheduledPushes, type LocalClock } from "@/domain/pushSchedule";
import { nowTime, today } from "../clock";
import { pushAllowedFor } from "./access";
import { runDueCampaigns } from "./adminCampaigns";
import { isPushConfigured } from "./config";
import { loadScheduleFacts, type DuePerson } from "./facts";
import { preferencesOf, prunePushLog } from "./repository";
import { getPushSender, type PushSender } from "./sender";
import { deliverPushes, summarizeOutcomes, type PushSummary } from "./service";

/** Every 5 minutes. */
export const PUSH_TICK_MS = 5 * 60_000;
/** First tick after start-up (lets the server finish booting). */
const FIRST_TICK_MS = 30_000;
/** People per batch. */
export const PUSH_TICK_BATCH = 200;
/** Advisory lock key of the scheduler (any constant bigint, unique to this job). */
export const PUSH_SCHEDULER_LOCK = 7_311_302_032;

export type PushTickResult =
  | { status: "disabled" }
  | { status: "quiet" }
  | { status: "locked" }
  | { status: "error" }
  /** `sent` / `failed` / `skipped` count the reminders; `campaigns` = admin campaigns delivered. */
  | ({ status: "ok"; people: number; campaigns: number } & PushSummary);

export interface PushTickDeps {
  db?: Db;
  sender?: PushSender | null;
  now?: Date;
}

/** One scheduler pass (see the module comment). Never throws. */
export async function runPushTick(deps: PushTickDeps = {}): Promise<PushTickResult> {
  const sender = deps.sender !== undefined ? deps.sender : getPushSender();
  if (!sender) return { status: "disabled" };
  const now = deps.now ?? new Date();
  const clock: LocalClock = { date: today(now), time: nowTime(now) };
  if (isQuietHours(clock.time)) return { status: "quiet" };
  const db = deps.db ?? getDb();
  try {
    return await db.transaction(async (tx) => {
      const [lock] = await tx.execute<{ locked: boolean }>(sql`select pg_try_advisory_xact_lock(${PUSH_SCHEDULER_LOCK}::bigint) as locked`);
      if (!lock?.locked) return { status: "locked" } as const;
      // The lock lives as long as this transaction; the work runs on the pool (other connections).
      const campaigns = await runDueCampaigns({ db, sender, now });
      const outcomes = [];
      let people = 0;
      let cursor: string | null = null;
      for (;;) {
        const rows: Array<{ userId: string }> = await db
          .selectDistinct({ userId: pushSubscriptions.userId })
          .from(pushSubscriptions)
          .where(and(cursor ? gt(pushSubscriptions.userId, cursor) : undefined, pushAllowedFor(pushSubscriptions.userId, now)))
          .orderBy(asc(pushSubscriptions.userId))
          .limit(PUSH_TICK_BATCH);
        if (!rows.length) break;
        cursor = rows[rows.length - 1]!.userId;
        const prefs = await preferencesOf(
          db,
          rows.map((r) => r.userId),
        );
        const due: DuePerson[] = rows
          .map((r) => ({ userId: r.userId, prefs: prefs.get(r.userId)!, due: dueSlots(clock, prefs.get(r.userId)!, r.userId) }))
          .filter((p) => p.due.length > 0);
        people += rows.length;
        if (due.length) {
          const facts = await loadScheduleFacts(db, clock, due, now);
          const items: Array<{ userId: string; message: PushMessage }> = [];
          for (const f of facts) for (const message of planScheduledPushes(clock, f)) items.push({ userId: f.userId, message });
          outcomes.push(...(await deliverPushes(items, { db, sender, now })));
        }
        if (rows.length < PUSH_TICK_BATCH) break;
      }
      await prunePushLog(db, now);
      return { status: "ok", people, campaigns: campaigns.campaigns, ...summarizeOutcomes(outcomes) } as const;
    });
  } catch (error) {
    console.error(`[push] scheduler tick failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { status: "error" };
  }
}

const globalForScheduler = globalThis as unknown as { __jamgymPushScheduler?: ReturnType<typeof setInterval> };

/** Whether the scheduler may run in this process. */
export function schedulerEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VITEST || env.NODE_ENV === "test") return false;
  // `next build` (prerender workers can load instrumentation): never send from a build.
  if (env.NEXT_PHASE === "phase-production-build") return false;
  if ((env.PUSH_SCHEDULER ?? "").toLowerCase() === "off") return false;
  return isPushConfigured(env);
}

/** Starts the interval once per process (hot reloads reuse it). Does nothing when disabled. */
export function startPushScheduler(): void {
  if (!schedulerEnabled() || globalForScheduler.__jamgymPushScheduler) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const result = await runPushTick();
      if (result.status === "ok" && (result.sent || result.failed || result.campaigns)) {
        console.log(`[push] tick: ${result.sent} sent, ${result.failed} failed, ${result.campaigns} campaigns`);
      }
    } finally {
      running = false;
    }
  };
  setTimeout(() => void tick(), FIRST_TICK_MS).unref?.();
  globalForScheduler.__jamgymPushScheduler = setInterval(() => void tick(), PUSH_TICK_MS);
  globalForScheduler.__jamgymPushScheduler.unref?.();
  console.log("[push] scheduler started");
}
