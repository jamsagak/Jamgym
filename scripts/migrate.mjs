// Applies the SQL migrations in ./drizzle. Plain JS so it runs in the production
// container without TypeScript tooling: `node scripts/migrate.mjs`.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const here = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = [join(here, "..", "drizzle"), join(here, "drizzle"), join(process.cwd(), "drizzle")].find(
  (p) => existsSync(join(p, "meta", "_journal.json")),
);

if (!process.env.DATABASE_URL) {
  console.error("[migrate] DATABASE_URL is not set");
  process.exit(1);
}
if (!migrationsFolder) {
  console.error("[migrate] drizzle migrations folder not found");
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
try {
  await migrate(drizzle(sql), { migrationsFolder });
  console.log("[migrate] migrations applied");
} catch (error) {
  console.error("[migrate] failed:", error);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
