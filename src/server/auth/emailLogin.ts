/**
 * "Entrar con mi correo": TNT members without a Google account sign in with the email
 * TNT has on file and a one-time code TNT emails them. Only TNT members get in: TNT
 * issues a code only for an eligible member's email and answers exactly the same for any
 * other email (a challenge that never verifies), so this flow never reveals who is a
 * member.
 *
 * 1. startEmailLogin: rate limits (per IP and per email, in the database), TNT's
 *    auth/email-challenge, then a login_challenges row with a random id. The browser
 *    gets only that id (an httpOnly cookie set by the server action).
 * 2. verifyEmailLoginCode: reserves one of the attempts atomically, asks TNT's
 *    link/verify, and on success stores the member and the hash of a one-time proof. The
 *    proof never leaves the server: the server action hands it straight to signIn().
 * 3. completeEmailLogin (the "email-code" Credentials provider's authorize): consumes the
 *    row (single use) and resolves the account: the member's linked account when its own
 *    email is the one that received the code, else the account with that email
 *    (case-insensitive), else a new one; then links the member. A member linked to an
 *    account with a different email is refused: TNT staff can change a member's email
 *    without verifying it, so that mailbox must never open someone else's account.
 *
 * Privacy: emails and codes are never logged, put in URLs, or returned to the client
 * (the masked destination is all the page shows). Rows are deleted on success, after too
 * many wrong codes, and once expired.
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { loginChallenges, tntMemberLinks, users, type UserRow } from "@/db/schema";
import {
  EMAIL_LOGIN_MAX_ATTEMPTS,
  EMAIL_LOGIN_PER_EMAIL,
  EMAIL_LOGIN_PER_IP,
  EMAIL_LOGIN_PROOF_TTL_MS,
  EMAIL_LOGIN_RESEND_AFTER_MS,
  emailLoginExpiry,
  isLoginChallengeId,
  maskEmail,
  normalizeLoginEmail,
} from "@/domain/emailLogin";
import { normalizeOtp } from "@/domain/tntLink";
import { hashedBucket, hitDbRateLimits } from "../dbRateLimit";
import { UserFacingError } from "../errors";
import { getTntGateway } from "../tnt/gateway";
import { createLink, getActiveLink } from "../tnt/links";
import { isTntError, type TntLinkChallenge } from "../tnt/port";
import { claimOwnerUser, getUserByEmail } from "../users/service";

export const EMAIL_LOGIN_MESSAGES = {
  invalidEmail: "Escribe un correo válido.",
  sent: "Si ese correo es de un socio de TNT con membresía activa, te enviamos un código. Revisa tu bandeja (y la carpeta de spam).",
  unavailable: "No pudimos enviar el código ahora. Inténtalo más tarde o entra con Google.",
  /** When the wait is unknown (TNT answered 429): its per-email limit is 5 per rolling hour. */
  wait: "Pediste varios códigos seguidos. Espera un rato (hasta una hora) y vuelve a intentarlo.",
  waitMinutes: (minutes: number) =>
    `Pediste varios códigos seguidos. Vuelve a intentarlo en ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
  resendTooSoon: "Espera un minuto antes de pedir otro código.",
  codeFormat: "El código tiene 6 dígitos.",
  wrongCode: "El código no es correcto. Revísalo e inténtalo de nuevo.",
  tooManyAttempts: "Demasiados códigos incorrectos. Pide un código nuevo.",
  expired: "El código venció o ya no es válido. Pide uno nuevo.",
  verifyUnavailable: "No pudimos comprobar el código ahora. Inténtalo de nuevo en unos minutos.",
  signInFailed: "No pudimos completar el ingreso. Pide un código nuevo e inténtalo otra vez.",
  refused: "No pudimos iniciar sesión con ese correo. Entra con Google o acércate a recepción.",
} as const;

/** The member and the account do not belong together (another member, or another email): refused (neutral message, no details). */
export class EmailLoginRefusedError extends Error {
  constructor() {
    super("email login refused");
    this.name = "EmailLoginRefusedError";
  }
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** HMAC of the normalised email (never the email itself) for login_challenges.email_hash. */
export const loginEmailHash = (email: string) => hashedBucket("login-email", email);

/** Deletes expired pre-login rows (run whenever new rows are created). */
export async function cleanupExpiredEmailLogins(now: Date = new Date()): Promise<void> {
  await getDb().delete(loginChallenges).where(lte(loginChallenges.expiresAt, now));
}

// ---------------------------------------------------------------------------
// 1. Ask for a code
// ---------------------------------------------------------------------------

export interface EmailLoginStarted {
  /** Random pre-login id: goes only into the httpOnly cookie. */
  challengeId: string;
  maskedDestination: string;
  /** When "Reenviar código" becomes available (ISO). */
  resendAt: string;
}

async function rateLimit(email: string, ip: string | null, now: Date): Promise<void> {
  const rules = [
    { bucket: loginEmailHash(email), rule: { ...EMAIL_LOGIN_PER_EMAIL, minIntervalMs: EMAIL_LOGIN_RESEND_AFTER_MS } },
    ...(ip ? [{ bucket: hashedBucket("login-ip", ip), rule: EMAIL_LOGIN_PER_IP }] : []),
  ];
  const result = await hitDbRateLimits(rules, now);
  if (!result.allowed) {
    throw new UserFacingError(
      result.retryAfterMs <= EMAIL_LOGIN_RESEND_AFTER_MS
        ? EMAIL_LOGIN_MESSAGES.resendTooSoon
        : EMAIL_LOGIN_MESSAGES.waitMinutes(Math.ceil(result.retryAfterMs / 60_000)),
    );
  }
}

/**
 * Asks TNT to email a sign-in code. Members and non-members get the same answer (TNT
 * hands out a never-verifying challenge for a non-member), so the page always shows the
 * same neutral message and the code step.
 */
export async function startEmailLogin(input: { email: unknown; ip: string | null }, now: Date = new Date()): Promise<EmailLoginStarted> {
  const email = normalizeLoginEmail(input.email);
  if (!email) throw new UserFacingError(EMAIL_LOGIN_MESSAGES.invalidEmail);
  const gateway = getTntGateway();
  if (gateway.kind === "disabled") throw new UserFacingError(EMAIL_LOGIN_MESSAGES.unavailable);
  await rateLimit(email, input.ip, now);
  await cleanupExpiredEmailLogins(now);

  let challenge: TntLinkChallenge;
  try {
    challenge = await gateway.emailLoginChallenge(email);
  } catch (error) {
    if (isTntError(error, "rate_limited")) throw new UserFacingError(EMAIL_LOGIN_MESSAGES.wait);
    if (!isTntError(error, "not_found")) {
      console.warn("[auth] email sign-in code not sent:", isTntError(error) ? error.kind : "error");
      throw new UserFacingError(EMAIL_LOGIN_MESSAGES.unavailable);
    }
    // Not in the contract (TNT answers 200 for anyone), but never reveal it: same answer, a dead challenge.
    challenge = { challengeId: `none-${randomUUID()}`, channel: "email", maskedDestination: maskEmail(email) };
  }

  const emailHash = loginEmailHash(email);
  const id = randomUUID();
  const db = getDb();
  await db.transaction(async (tx) => {
    // TNT retires the earlier pending code of this email: the earlier pre-login row is useless.
    await tx.delete(loginChallenges).where(eq(loginChallenges.emailHash, emailHash));
    await tx.insert(loginChallenges).values({
      id,
      emailHash,
      email,
      tntChallengeId: challenge.challengeId,
      // Always the typed email, masked here (never a different destination TNT might name).
      maskedDestination: maskEmail(email),
      attempts: 0,
      createdAt: now,
      expiresAt: emailLoginExpiry(now, challenge.expiresAt),
    });
  });
  return { challengeId: id, maskedDestination: maskEmail(email), resendAt: new Date(now.getTime() + EMAIL_LOGIN_RESEND_AFTER_MS).toISOString() };
}

/** "Reenviar código": a new code for the email of the open pre-login row (the client never sends it again). */
export async function resendEmailLogin(challengeId: unknown, ip: string | null, now: Date = new Date()): Promise<EmailLoginStarted> {
  if (!isLoginChallengeId(challengeId)) throw new UserFacingError(EMAIL_LOGIN_MESSAGES.expired);
  const [row] = await getDb()
    .select({ email: loginChallenges.email, verifiedAt: loginChallenges.verifiedAt })
    .from(loginChallenges)
    .where(eq(loginChallenges.id, challengeId))
    .limit(1);
  if (!row || row.verifiedAt) throw new UserFacingError(EMAIL_LOGIN_MESSAGES.expired);
  return startEmailLogin({ email: row.email, ip }, now);
}

/** The open (unexpired, unverified) pre-login challenge, for the code step after a reload. */
export async function getOpenEmailLogin(challengeId: unknown, now: Date = new Date()): Promise<{ maskedDestination: string; resendAt: string } | null> {
  if (!isLoginChallengeId(challengeId)) return null;
  const [row] = await getDb()
    .select({ maskedDestination: loginChallenges.maskedDestination, createdAt: loginChallenges.createdAt })
    .from(loginChallenges)
    .where(and(eq(loginChallenges.id, challengeId), gt(loginChallenges.expiresAt, now), isNull(loginChallenges.verifiedAt)))
    .limit(1);
  if (!row) return null;
  return { maskedDestination: row.maskedDestination, resendAt: new Date(row.createdAt.getTime() + EMAIL_LOGIN_RESEND_AFTER_MS).toISOString() };
}

/** "Usar otro correo": forgets the pre-login row. */
export async function cancelEmailLogin(challengeId: unknown): Promise<void> {
  if (!isLoginChallengeId(challengeId)) return;
  await getDb().delete(loginChallenges).where(eq(loginChallenges.id, challengeId));
}

// ---------------------------------------------------------------------------
// 2. Check the code
// ---------------------------------------------------------------------------

/**
 * Checks the code with TNT. Each try reserves one of the EMAIL_LOGIN_MAX_ATTEMPTS with a
 * single conditional UPDATE before TNT is asked, so parallel requests cannot get more
 * guesses; the row is deleted after the last wrong one. Returns the one-time proof for
 * signIn("email-code") (held by the server only, valid for EMAIL_LOGIN_PROOF_TTL_MS).
 */
export async function verifyEmailLoginCode(challengeId: unknown, rawOtp: unknown, now: Date = new Date()): Promise<{ proof: string }> {
  if (!isLoginChallengeId(challengeId)) throw new UserFacingError(EMAIL_LOGIN_MESSAGES.expired);
  const otp = normalizeOtp(String(rawOtp ?? ""));
  if (!otp) throw new UserFacingError(EMAIL_LOGIN_MESSAGES.codeFormat);
  const db = getDb();
  const [reserved] = await db
    .update(loginChallenges)
    .set({ attempts: sql`${loginChallenges.attempts} + 1` })
    .where(
      and(
        eq(loginChallenges.id, challengeId),
        lt(loginChallenges.attempts, EMAIL_LOGIN_MAX_ATTEMPTS),
        gt(loginChallenges.expiresAt, now),
        isNull(loginChallenges.verifiedAt),
      ),
    )
    .returning({ tntChallengeId: loginChallenges.tntChallengeId, attempts: loginChallenges.attempts });
  if (!reserved) {
    const [row] = await db
      .select({ attempts: loginChallenges.attempts, expiresAt: loginChallenges.expiresAt, verifiedAt: loginChallenges.verifiedAt })
      .from(loginChallenges)
      .where(eq(loginChallenges.id, challengeId))
      .limit(1);
    await cancelEmailLogin(challengeId);
    if (row && !row.verifiedAt && row.expiresAt > now && row.attempts >= EMAIL_LOGIN_MAX_ATTEMPTS) {
      throw new UserFacingError(EMAIL_LOGIN_MESSAGES.tooManyAttempts);
    }
    throw new UserFacingError(EMAIL_LOGIN_MESSAGES.expired);
  }

  const gateway = getTntGateway();
  let memberId: string;
  try {
    ({ memberId } = await gateway.verifyLinkChallenge({ challengeId: reserved.tntChallengeId, otp }));
  } catch (error) {
    if (isTntError(error, "otp_invalid")) {
      if (reserved.attempts >= EMAIL_LOGIN_MAX_ATTEMPTS) {
        await cancelEmailLogin(challengeId);
        throw new UserFacingError(EMAIL_LOGIN_MESSAGES.tooManyAttempts);
      }
      throw new UserFacingError(EMAIL_LOGIN_MESSAGES.wrongCode);
    }
    // TNT could not answer: the guess was never checked, so it does not count.
    await db
      .update(loginChallenges)
      .set({ attempts: sql`greatest(${loginChallenges.attempts} - 1, 0)` })
      .where(eq(loginChallenges.id, challengeId));
    if (isTntError(error, "rate_limited")) throw new UserFacingError(EMAIL_LOGIN_MESSAGES.wait);
    console.warn("[auth] email sign-in code not checked:", isTntError(error) ? error.kind : "error");
    throw new UserFacingError(EMAIL_LOGIN_MESSAGES.verifyUnavailable);
  }

  // The member code is needed to link; the display name names a new account. TNT's code is
  // already used, so when the summary cannot be read the person starts again.
  let memberCode: string | null = null;
  let memberName: string | null = null;
  try {
    const summary = await gateway.getMemberSummary(memberId);
    memberCode = summary.member.code;
    memberName = summary.member.displayName.trim() || null;
  } catch {
    const [link] = await db
      .select({ memberCode: tntMemberLinks.memberCode })
      .from(tntMemberLinks)
      .where(and(eq(tntMemberLinks.tntMemberId, memberId), isNull(tntMemberLinks.revokedAt)))
      .limit(1);
    memberCode = link?.memberCode ?? null;
  }
  if (!memberCode) {
    await cancelEmailLogin(challengeId);
    throw new UserFacingError(EMAIL_LOGIN_MESSAGES.signInFailed);
  }

  const proof = randomBytes(32).toString("base64url");
  const [verified] = await db
    .update(loginChallenges)
    .set({
      tntMemberId: memberId,
      memberCode,
      memberName,
      proofHash: sha256(proof),
      verifiedAt: now,
      expiresAt: sql`least(${loginChallenges.expiresAt}, ${new Date(now.getTime() + EMAIL_LOGIN_PROOF_TTL_MS).toISOString()}::timestamptz)`,
    })
    .where(and(eq(loginChallenges.id, challengeId), isNull(loginChallenges.verifiedAt)))
    .returning({ id: loginChallenges.id });
  if (!verified) throw new UserFacingError(EMAIL_LOGIN_MESSAGES.expired);
  return { proof };
}

// ---------------------------------------------------------------------------
// 3. Sign in (Credentials provider "email-code")
// ---------------------------------------------------------------------------

/**
 * The account with this email, else a new one. A new account is named with TNT's member
 * name, or left unnamed (null) when TNT has none: the email's local part is never stored as
 * a name, because names are shown to other members (rankings, friends) and would expose the
 * address. Every place that shows a person falls back to their @username.
 */
async function findOrCreateMemberUser(email: string, memberName: string | null, now: Date): Promise<UserRow> {
  const existing = await getUserByEmail(email);
  if (existing) return existing;
  const name = memberName?.trim() || null;
  // An ADMIN_EMAILS person takes over the owner user, exactly as with Google.
  const claimed = await claimOwnerUser({ email, name, emailVerified: now });
  if (claimed) return claimed;
  await getDb().insert(users).values({ email, name, emailVerified: now }).onConflictDoNothing({ target: users.email });
  const created = await getUserByEmail(email);
  if (!created) throw new Error("User insert returned no row");
  return created;
}

/**
 * authorize() of the "email-code" provider. Consumes the verified pre-login row (single
 * use: one DELETE … RETURNING) and returns the account to sign in, or null when the id
 * or proof is not valid (unknown, already used, expired, unverified). Throws
 * EmailLoginRefusedError when the member is linked to an account with a different email,
 * or when the account with this email is linked to a different TNT member.
 */
export async function completeEmailLogin(input: { challengeId: unknown; proof: unknown }, now: Date = new Date()): Promise<UserRow | null> {
  const { challengeId, proof } = input;
  if (!isLoginChallengeId(challengeId) || typeof proof !== "string" || proof.length < 32 || proof.length > 128) return null;
  const proofHash = sha256(proof);
  const [row] = await getDb()
    .delete(loginChallenges)
    .where(
      and(
        eq(loginChallenges.id, challengeId),
        isNotNull(loginChallenges.verifiedAt),
        isNotNull(loginChallenges.proofHash),
        gt(loginChallenges.expiresAt, now),
        eq(loginChallenges.proofHash, proofHash),
      ),
    )
    .returning();
  if (!row?.tntMemberId || !row.memberCode || !row.proofHash) return null;
  // Belt and braces: the hash already matched in SQL; compare again in constant time.
  if (!timingSafeEqual(Buffer.from(row.proofHash), Buffer.from(proofHash))) return null;
  const member = { id: row.tntMemberId, code: row.memberCode };

  // 1. The member's linked account, only when its own email received the code. TNT staff
  // can change a member's email without verifying it, so a different mailbox (one that
  // could belong to anyone) never opens a linked account, least of all an owner or admin.
  const [linked] = await getDb()
    .select({ user: users })
    .from(tntMemberLinks)
    .innerJoin(users, eq(users.id, tntMemberLinks.userId))
    .where(and(eq(tntMemberLinks.tntMemberId, member.id), isNull(tntMemberLinks.revokedAt)))
    .limit(1);
  if (linked) {
    if (normalizeLoginEmail(linked.user.email) === row.email) return linked.user;
    throw new EmailLoginRefusedError();
  }

  // 2. The account with this email, else 3. a new one; then link the member to it.
  const user = await findOrCreateMemberUser(row.email, row.memberName, now);
  const active = await getActiveLink(user.id);
  if (active && active.tntMemberId !== member.id) throw new EmailLoginRefusedError();
  try {
    await createLink(user.id, member, "email");
  } catch (error) {
    // A concurrent link of this account or member to someone else: refuse without details.
    if (error instanceof UserFacingError) throw new EmailLoginRefusedError();
    throw error;
  }
  return user;
}
