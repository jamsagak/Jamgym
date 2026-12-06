import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;
/** A database handle or an open transaction. */
export type DbExecutor = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

const globalForDb = globalThis as unknown as { __jamgymDb?: Db; __jamgymSql?: postgres.Sql };

/**
 * Lazily created singleton (survives Next.js hot reloads). Lazy so that importing
 * modules at build time never needs DATABASE_URL.
 */
export function getDb(): Db {
  if (!globalForDb.__jamgymDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    const sql = postgres(url, { max: 5 });
    globalForDb.__jamgymSql = sql;
    globalForDb.__jamgymDb = drizzle(sql, { schema });
  }
  return globalForDb.__jamgymDb;
}

/** Closes the pool (scripts and tests). */
export async function closeDb(): Promise<void> {
  await globalForDb.__jamgymSql?.end({ timeout: 5 });
  globalForDb.__jamgymSql = undefined;
  globalForDb.__jamgymDb = undefined;
}
