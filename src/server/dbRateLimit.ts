/**
 * Database-backed rolling-window rate limit (rate_limit_events). Unlike the in-memory
 * limiter (rateLimit.ts) it is shared by every server process and survives restarts, so
 * it guards the public, unauthenticated endpoints (the email sign-in). Each check runs
 * in a transaction under an advisory lock on the bucket, so parallel requests cannot
 * slip past the limit. Only accepted hits are recorded.
 *
 * Buckets must already be hashed (see hashedBucket): never a plain email or IP.
 */
import { createHmac } from "node:crypto";
import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { rateLimitEvents } from "@/db/schema";
import { authSecret } from "@/lib/auth";

export interface DbRateLimit {
  limit: number;
  windowMs: number;
  /** Optional minimum gap between two accepted hits (e.g. "resend after 60 s"). */
  minIntervalMs?: number;
}

export type DbRateLimitResult = { allowed: true } | { allowed: false; retryAfterMs: number };

/** Hits older than this are deleted (longer than any window in use). */
const RETENTION_MS = 24 * 3_600_000;

/**
 * A bucket name for `value` (an email or an IP): an HMAC keyed with AUTH_SECRET, so the
 * table never holds the value itself, and a leaked table cannot be reversed by hashing
 * guesses without the secret.
 */
export function hashedBucket(prefix: string, value: string): string {
  const key = authSecret() ?? "jamgym-rate-limit";
  return `${prefix}:${createHmac("sha256", key).update(`${prefix}\u0000${value}`).digest("base64url")}`;
}

/**
 * Checks every rule in order and, only when all of them allow it, records one hit in
 * each bucket. Returns the longest wait when any rule refuses.
 */
export async function hitDbRateLimits(
  rules: { bucket: string; rule: DbRateLimit }[],
  now: Date = new Date(),
  db: DbExecutor = getDb(),
): Promise<DbRateLimitResult> {
  return db.transaction(async (tx) => {
    // Fixed lock order (sorted buckets) so two requests sharing buckets never deadlock.
    for (const bucket of [...new Set(rules.map((r) => r.bucket))].sort()) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`rate:${bucket}`}))`);
    }
    let retryAfterMs = 0;
    for (const { bucket, rule } of rules) {
      const since = new Date(now.getTime() - rule.windowMs);
      const hits = await tx
        .select({ createdAt: rateLimitEvents.createdAt })
        .from(rateLimitEvents)
        .where(and(eq(rateLimitEvents.bucket, bucket), gt(rateLimitEvents.createdAt, since)))
        .orderBy(desc(rateLimitEvents.createdAt))
        .limit(rule.limit);
      if (hits.length >= rule.limit) {
        // The oldest counted hit leaves the window first.
        const oldest = hits[hits.length - 1]!.createdAt.getTime();
        retryAfterMs = Math.max(retryAfterMs, oldest + rule.windowMs - now.getTime());
      }
      const latest = hits[0]?.createdAt.getTime();
      if (rule.minIntervalMs && latest !== undefined && now.getTime() - latest < rule.minIntervalMs) {
        retryAfterMs = Math.max(retryAfterMs, latest + rule.minIntervalMs - now.getTime());
      }
    }
    if (retryAfterMs > 0) return { allowed: false, retryAfterMs: Math.max(1000, retryAfterMs) };
    await tx.insert(rateLimitEvents).values(rules.map(({ bucket }) => ({ bucket, createdAt: now })));
    await tx.delete(rateLimitEvents).where(lt(rateLimitEvents.createdAt, new Date(now.getTime() - RETENTION_MS)));
    return { allowed: true };
  });
}
