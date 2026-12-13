/**
 * Rate limit of the APP_PASSWORD fallback sign-in (src/auth.ts, "password" provider).
 * Database-backed (shared by every server process): every attempt counts, per client IP
 * and across all IPs, so neither one address nor many can guess the password quickly.
 * Checked inside the provider's authorize, so posting straight to the Auth.js callback
 * route is limited too. Buckets are HMACs: the table never holds an IP.
 */
import type { DbExecutor } from "@/db/client";
import { hashedBucket, hitDbRateLimits, type DbRateLimit } from "../dbRateLimit";

/** Attempts per client IP. */
export const PASSWORD_LOGIN_PER_IP: DbRateLimit = { limit: 10, windowMs: 15 * 60_000 };
/** Attempts from everyone together (distributed guessing). */
export const PASSWORD_LOGIN_GLOBAL: DbRateLimit = { limit: 60, windowMs: 60 * 60_000 };

export const PASSWORD_LOGIN_RATE_LIMITED = "Demasiados intentos. Espera unos minutos y vuelve a probar.";

/** Records one password attempt; false when this IP, or everyone together, tried too often. */
export async function allowPasswordAttempt(ip: string | null, now: Date = new Date(), db?: DbExecutor): Promise<boolean> {
  const rules = [
    { bucket: "password-login:all", rule: PASSWORD_LOGIN_GLOBAL },
    ...(ip ? [{ bucket: hashedBucket("password-login-ip", ip), rule: PASSWORD_LOGIN_PER_IP }] : []),
  ];
  const result = await hitDbRateLimits(rules, now, db);
  return result.allowed;
}
