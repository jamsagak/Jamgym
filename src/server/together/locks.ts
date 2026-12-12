/**
 * Lock order for every "Entrenar juntos" write (see the spec, section 3.1):
 * 1. lockActor, only where a per-user cap is counted;
 * 2. lockPair (src/server/social/access.ts), the same lock as every friendship change;
 * 3. conditional row updates or re-selects. Never a row lock before lockPair.
 * Several pairs in one transaction are locked in ascending pairLockKey order.
 */
import { sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";

/** Serializes the actor's capped Together writes (concurrent sends to different friends). */
export async function lockActor(tx: DbExecutor, actorId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`together:${actorId}`}))`);
}

/** The key lockPair hashes for `a` and `b`; sort by it when locking several pairs. */
export function pairLockKey(a: string, b: string): string {
  const [low, high] = [a, b].sort();
  return `friendship:${low}:${high}`;
}
