"use server";

import { AuthError } from "next-auth";
import { cookies, headers } from "next/headers";
import { EMAIL_CODE_PROVIDER, EMAIL_CODE_REFUSED, PASSWORD_RATE_LIMITED, signIn, signOut } from "@/auth";
import { EMAIL_LOGIN_COOKIE, EMAIL_LOGIN_COOKIE_PATH, emailLoginCookieOptions } from "@/domain/emailLogin";
import { authMode, isDevLoginEnabled, safeNextPath } from "@/lib/auth";
import {
  cancelEmailLogin,
  EMAIL_LOGIN_MESSAGES,
  getOpenEmailLogin,
  resendEmailLogin,
  startEmailLogin,
  verifyEmailLoginCode,
  type EmailLoginStarted,
} from "@/server/auth/emailLogin";
import { PASSWORD_LOGIN_RATE_LIMITED } from "@/server/auth/passwordLogin";
import { UserFacingError } from "@/server/errors";
import { clientIpFromHeaders } from "@/server/trainer/requestMeta";

export interface LoginState {
  error: string | null;
}

/** "Continuar con Google": starts the OAuth flow (redirects). */
export async function googleLogin(formData: FormData): Promise<void> {
  await signIn("google", { redirectTo: safeNextPath(String(formData.get("next") ?? "/")) });
}

/** Password fallback (only when Google is not configured): signs in as the owner user. */
export async function passwordLogin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (authMode() !== "password") return { error: "El acceso con contraseña no está activado." };
  try {
    await signIn("password", {
      password: String(formData.get("password") ?? ""),
      redirectTo: safeNextPath(String(formData.get("next") ?? "/")),
    });
  } catch (error) {
    // signIn redirects by throwing; only Auth.js errors mean a failed login.
    if (error instanceof AuthError) {
      const limited = (error as { code?: unknown }).code === PASSWORD_RATE_LIMITED;
      return { error: limited ? PASSWORD_LOGIN_RATE_LIMITED : "Contraseña incorrecta." };
    }
    throw error;
  }
  return { error: null };
}

/** Local development only: sign in as any email to try the app as another user. */
export async function devLogin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (!isDevLoginEnabled()) return { error: "Solo disponible en desarrollo." };
  try {
    await signIn("dev", { email: String(formData.get("email") ?? ""), redirectTo: "/" });
  } catch (error) {
    if (error instanceof AuthError) return { error: "Escribe un email válido." };
    throw error;
  }
  return { error: null };
}

// ---------------------------------------------------------------------------
// "Entrar con mi correo" (Google mode only). The browser holds only the random pre-login
// id, in an httpOnly cookie scoped to /login; the email and the code travel in the action
// body (never a URL) and are never logged.
// ---------------------------------------------------------------------------

export type EmailLoginResult<T = undefined> =
  | { ok: true; data: T }
  /** `restart`: the pre-login challenge is gone (used up, expired): back to the email step. */
  | { ok: false; error: string; restart?: boolean };

export interface EmailCodeSent {
  maskedDestination: string;
  /** When "Reenviar código" becomes available (ISO). */
  resendAt: string;
  /** The same neutral sentence for members and non-members. */
  notice: string;
}

async function setLoginCookie(id: string): Promise<void> {
  (await cookies()).set(EMAIL_LOGIN_COOKIE, id, emailLoginCookieOptions());
}

async function readLoginCookie(): Promise<string | undefined> {
  return (await cookies()).get(EMAIL_LOGIN_COOKIE)?.value;
}

async function clearLoginCookie(): Promise<void> {
  (await cookies()).delete({ name: EMAIL_LOGIN_COOKIE, path: EMAIL_LOGIN_COOKIE_PATH });
}

/** A safe message only: unexpected errors are logged by name (a query error could echo the email). */
function emailLoginError(error: unknown, fallback: string): string {
  if (error instanceof UserFacingError) return error.message;
  console.warn("[auth] email sign-in error:", error instanceof Error ? error.name : "error");
  return fallback;
}

const sent = (started: EmailLoginStarted): EmailCodeSent => ({
  maskedDestination: started.maskedDestination,
  resendAt: started.resendAt,
  notice: EMAIL_LOGIN_MESSAGES.sent,
});

async function clientIp(): Promise<string | null> {
  return clientIpFromHeaders(await headers());
}

/** Step 1: "Ingresa tu correo". Always the same answer whether or not the email is a member's. */
export async function startEmailLoginAction(email: string): Promise<EmailLoginResult<EmailCodeSent>> {
  if (authMode() !== "google") return { ok: false, error: EMAIL_LOGIN_MESSAGES.unavailable };
  try {
    const started = await startEmailLogin({ email: String(email ?? ""), ip: await clientIp() });
    await setLoginCookie(started.challengeId);
    return { ok: true, data: sent(started) };
  } catch (error) {
    return { ok: false, error: emailLoginError(error, EMAIL_LOGIN_MESSAGES.unavailable) };
  }
}

/** "Reenviar código": a new code for the same email (read from the server-side row, never resent by the client). */
export async function resendEmailLoginAction(): Promise<EmailLoginResult<EmailCodeSent>> {
  if (authMode() !== "google") return { ok: false, error: EMAIL_LOGIN_MESSAGES.unavailable };
  const previous = await readLoginCookie();
  try {
    const started = await resendEmailLogin(previous, await clientIp());
    await setLoginCookie(started.challengeId);
    return { ok: true, data: sent(started) };
  } catch (error) {
    const restart = !(await getOpenEmailLogin(previous));
    if (restart) await clearLoginCookie();
    return { ok: false, error: emailLoginError(error, EMAIL_LOGIN_MESSAGES.unavailable), restart };
  }
}

/**
 * Step 2: the 6-digit code. On success signs in through the "email-code" provider with
 * the pre-login id and the one-time proof (both server-side) and redirects to `next`.
 */
export async function verifyEmailLoginAction(input: { otp: string; next?: string }): Promise<EmailLoginResult> {
  if (authMode() !== "google") return { ok: false, error: EMAIL_LOGIN_MESSAGES.unavailable };
  const challengeId = await readLoginCookie();
  let proof: string;
  try {
    ({ proof } = await verifyEmailLoginCode(challengeId, String(input?.otp ?? "")));
  } catch (error) {
    const restart = !(await getOpenEmailLogin(challengeId));
    if (restart) await clearLoginCookie();
    return { ok: false, error: emailLoginError(error, EMAIL_LOGIN_MESSAGES.verifyUnavailable), restart };
  }
  await clearLoginCookie();
  try {
    await signIn(EMAIL_CODE_PROVIDER, { challengeId, proof, redirectTo: safeNextPath(input?.next) });
  } catch (error) {
    // signIn redirects by throwing; only Auth.js errors mean a failed sign-in.
    if (error instanceof AuthError) {
      const refused = (error as { code?: unknown }).code === EMAIL_CODE_REFUSED;
      return { ok: false, error: refused ? EMAIL_LOGIN_MESSAGES.refused : EMAIL_LOGIN_MESSAGES.signInFailed, restart: true };
    }
    throw error;
  }
  return { ok: true, data: undefined };
}

/** "Usar otro correo": forgets the open pre-login challenge. */
export async function cancelEmailLoginAction(): Promise<void> {
  await cancelEmailLogin(await readLoginCookie());
  await clearLoginCookie();
}

export async function logout(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
