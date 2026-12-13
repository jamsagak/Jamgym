/**
 * Rules of the "Entrar con mi correo" sign-in (members without a Google account get a
 * one-time code from TNT). Pure, no DB: see src/server/auth/emailLogin.ts for the flow.
 */
import { isValidEmail, normalizeEmail } from "@/lib/auth";

/** Codes a pre-login challenge accepts before the person must ask for a new one. */
export const EMAIL_LOGIN_MAX_ATTEMPTS = 5;
/** Our expiry of a pre-login challenge (TNT's own code expiry wins when it is earlier). */
export const EMAIL_LOGIN_TTL_MINUTES = 10;
/** After TNT verified the code, the one-time proof must be used within this time. */
export const EMAIL_LOGIN_PROOF_TTL_MS = 2 * 60_000;
/** A new code for the same email can be asked for after this long ("Reenviar código"). */
export const EMAIL_LOGIN_RESEND_AFTER_MS = 60_000;
/** Codes per email per rolling hour (TNT applies the same limit on its side). */
export const EMAIL_LOGIN_PER_EMAIL = { limit: 5, windowMs: 60 * 60_000 } as const;
/** Code requests per client IP per rolling hour. */
export const EMAIL_LOGIN_PER_IP = { limit: 20, windowMs: 60 * 60_000 } as const;
/** Cookie holding only the random pre-login id (httpOnly, Secure, SameSite=Lax, /login only). */
export const EMAIL_LOGIN_COOKIE = "jamgym_login_challenge";
/** Lifetime of that cookie: a little longer than the challenge itself. */
export const EMAIL_LOGIN_COOKIE_MAX_AGE_S = (EMAIL_LOGIN_TTL_MINUTES + 5) * 60;
/** The cookie is sent only to /login (where the server actions run). */
export const EMAIL_LOGIN_COOKIE_PATH = "/login";

/** Flags of the pre-login cookie. Secure everywhere except a local development server on plain http. */
export function emailLoginCookieOptions(nodeEnv: string | undefined = process.env.NODE_ENV) {
  return {
    httpOnly: true,
    secure: nodeEnv !== "development",
    sameSite: "lax" as const,
    path: EMAIL_LOGIN_COOKIE_PATH,
    maxAge: EMAIL_LOGIN_COOKIE_MAX_AGE_S,
  };
}

/** The normalised email (trimmed, lower-case, at most 254 characters), or null when malformed. */
export function normalizeLoginEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = normalizeEmail(raw);
  return email.length <= 254 && isValidEmail(email) ? email : null;
}

/** "juan@hotmail.com" → "j***@hotmail.com" (the email that was typed, never another one). */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  return `${email.slice(0, 1)}***@${email.slice(at + 1)}`;
}

/** A readable name for a new account when TNT gave none: the email's local part ("ana.perez" → "ana.perez"). */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0]?.trim() ?? "";
  return local.slice(0, 64) || "Socio";
}

/** Our expiry of a challenge: the TTL, or TNT's own expiry when it is valid and earlier. */
export function emailLoginExpiry(now: Date, tntExpiresAt: string | undefined): Date {
  const ours = new Date(now.getTime() + EMAIL_LOGIN_TTL_MINUTES * 60_000);
  const theirs = tntExpiresAt ? new Date(tntExpiresAt) : null;
  return theirs && !Number.isNaN(theirs.getTime()) && theirs > now && theirs < ours ? theirs : ours;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A pre-login id as stored (random UUID); anything else from a cookie or a form is ignored. */
export function isLoginChallengeId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
