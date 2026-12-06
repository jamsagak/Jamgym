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

/** Development-only sign-in as any email (to try the app as several users). Never in production. */
export function isDevLoginEnabled(env: Env = process.env): boolean {
  return env.NODE_ENV === "development" && authMode(env) === "none";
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

/** COACH_DAILY_LIMIT: coach messages per user and day (default 40; admins are unlimited). */
export function coachDailyLimit(env: Env = process.env): number {
  const n = Number.parseInt(env.COACH_DAILY_LIMIT ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : 40;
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

/** Paths reachable without a session (PWA assets are excluded by the middleware matcher). */
export function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/sin-invitacion" ||
    pathname === "/api/auth" ||
    pathname.startsWith("/api/auth/")
  );
}
