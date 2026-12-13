/**
 * Per-request memoisation of read queries that several parts of one page render ask for
 * (the page, TabTopBar and the services they call): the same profile, active routine,
 * friend list... is then read once per request instead of up to six times.
 *
 * Built on React cache(), so a memoised value only lives while one server component
 * request renders. In server actions, route handlers and tests cache() is a plain call,
 * so a read that follows a write there always sees the write. Reads on a transaction are
 * never memoised: only calls on the shared pool (`getDb()`) are.
 */
import { cache } from "react";
import { getDb, type DbExecutor } from "@/db/client";

/**
 * Wraps a `(db, ...args)` read so pool calls with the same (primitive) arguments share one
 * promise during a render. Callers must treat the result as read-only.
 */
export function memoizePoolRead<A extends (string | number | boolean | null)[], R>(
  read: (db: DbExecutor, ...args: A) => Promise<R>,
): (db: DbExecutor, ...args: A) => Promise<R> {
  const memo = cache((...args: A) => read(getDb(), ...args));
  return (db, ...args) => (db === getDb() ? memo(...args) : read(db, ...args));
}
