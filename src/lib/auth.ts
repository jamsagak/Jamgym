/**
 * Auth configuration read from the environment. Edge-safe (no Node or DB imports):
 * the middleware uses it too.
 *
 * Modes:
 * - "google":   AUTH_GOOGLE_ID + AUTH_GOOGLE_SECRET set → "Continuar con Google", invite-only.
 * - "password": no Google but APP_PASSWORD set → the password signs in as the owner user
 *               (fallback so a deploy without Google can never lock the owner out).
 * - "none":     neither (local development) → no login; requests act as the owner user,
 *               and in development /login also offers a test sign-in as any email.
 */
export type AuthMode = "google" | "password" | "none";

type Env = Record<string, string | undefined>;

const filled = (value: string | undefined): boolean => Boolean(value?.trim());

export function isGoogleConfigured(env: Env = process.env): boolean {
  return filled(env.AUTH_GOOGLE_ID) && filled(env.AUTH_GOOGLE_SECRET);
}

export function authMode(env: Env = process.env): AuthMode {
  if (isGoogleConfigured(env)) return "google";
  if (filled(env.APP_PASSWORD)) return "password";
  return "none";
}

/** True when a session is required to use the app. */
export function isAuthEnabled(env: Env = process.env): boolean {
  return authMode(env) !== "none";
}

/**
 * Open access (no login, every request acts as the owner) exists only for local
 * development, gated like TNT_DEV_FAKE: NODE_ENV=development and no auth configured.
 */
export function isOpenAccessMode(env: Env = process.env): boolean {
  return env.NODE_ENV === "development" && authMode(env) === "none";
}

/**
 * True when the app must refuse to serve: no auth configured outside development (for
 * example a production deploy that lost its auth env vars). It fails closed, never open.
 */
export function isAuthMisconfigured(env: Env = process.env): boolean {
  return authMode(env) === "none" && env.NODE_ENV !== "development";
}

/** Development-only sign-in as any email (to try the app as several users). Never in production. */
export function isDevLoginEnabled(env: Env = process.env): boolean {
  return isOpenAccessMode(env);
}

/** Fixed secret for local development without AUTH_SECRET (dev test sign-in only). */
const DEV_ONLY_SECRET = "jamgym-local-development-only-secret";

/** AUTH_SECRET, or a fixed dev-only value when nothing is configured in development. */
export function authSecret(env: Env = process.env): string | undefined {
  if (filled(env.AUTH_SECRET)) return env.AUTH_SECRET;
  return isDevLoginEnabled(env) ? DEV_ONLY_SECRET : undefined;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** ADMIN_EMAILS: comma-separated, case-insensitive. */
export function adminEmails(env: Env = process.env): string[] {
  return (env.ADMIN_EMAILS ?? "")
    .split(",")
    .map(normalizeEmail)
    .filter((e) => e.includes("@"));
}

export function isAdminEmail(email: string | null | undefined, env: Env = process.env): boolean {
  return !!email && adminEmails(env).includes(normalizeEmail(email));
}

/** Simple email shape check for the invitations form. */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.trim().length <= 254;
}

/** COACH_DAILY_LIMIT: coach messages per user and day (default 20; admins are unlimited). */
export function coachDailyLimit(env: Env = process.env): number {
  const n = Number.parseInt(env.COACH_DAILY_LIMIT ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : 20;
}

/** Default spend caps per member (estimated USD): about 25 coach turns a day, a few dollars a month. */
export const DEFAULT_COACH_DAILY_USD_CAP = 0.5;
export const DEFAULT_COACH_MONTHLY_USD_CAP = 5;

/** A USD cap: unset or invalid = the default, "off" = no cap, otherwise a number >= 0. */
function usdCap(value: string | undefined, fallback: number): number | null {
  const raw = value?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === "off") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Coach limits per user: COACH_DAILY_LIMIT (messages), COACH_DAILY_USD_CAP and
 * COACH_MONTHLY_USD_CAP (estimated spend, "off" disables one), and
 * COACH_CAPS_INCLUDE_ADMINS=true to apply the USD caps to admins too.
 */
export function coachCaps(env: Env = process.env): {
  dailyMessages: number;
  dailyUsd: number | null;
  monthlyUsd: number | null;
  includeAdmins: boolean;
} {
  return {
    dailyMessages: coachDailyLimit(env),
    dailyUsd: usdCap(env.COACH_DAILY_USD_CAP, DEFAULT_COACH_DAILY_USD_CAP),
    monthlyUsd: usdCap(env.COACH_MONTHLY_USD_CAP, DEFAULT_COACH_MONTHLY_USD_CAP),
    includeAdmins: env.COACH_CAPS_INCLUDE_ADMINS?.trim().toLowerCase() === "true",
  };
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Only local paths (never `//host` or absolute URLs) are accepted as post-login targets. */
export function safeNextPath(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}

/**
 * Paths reachable without a session (PWA assets are excluded by the middleware matcher).
 * /api/media/* serves exercise demos, which are not private.
 */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/sin-invitacion" ||
    pathname === "/api/auth" ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/media/")
  );
}
