/**
 * Linking an app account to a TNT member.
 *
 * (A) After Google sign-in, when the (verified) email resolves to a TNT member, the app
 *     asks "¿Eres tú? {firstName} · {sede}" and links on confirmation (method "email").
 * (C) Fallback: member code + document type + number → TNT emails a 6-digit code to the
 *     address on file (we only show it masked) → entering it links (method "otp").
 *
 * The document number travels only in the request body to our server and straight on
 * to TNT: it is never stored, logged or echoed. Unlinking keeps the history
 * (revoked_at) and clears the cached membership.
 */
import { and, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { adminAuditLog, tntLinkChallenges, tntMemberLinks, tntMembershipCache, users, type TntLinkMethod, type TntMemberLinkRow } from "@/db/schema";
import { CHALLENGE_TTL_MINUTES, isDocumentType, MAX_OTP_ATTEMPTS, normalizeDocumentNumber, normalizeMemberCode, normalizeOtp } from "@/domain/tntLink";
import { isValidEmail, normalizeEmail } from "@/lib/auth";
import { isUniqueViolation, UserFacingError } from "../errors";
import { createRateLimiter } from "../rateLimit";
import { deliverPendingRoutines, lockTntMember } from "../trainer/assignments";
import { getTntGateway } from "./gateway";
import { isTntError, type TntMemberMatch } from "./port";

export const TNT_UNAVAILABLE_MESSAGE = "TNT no responde ahora mismo. Inténtalo de nuevo en unos minutos.";
export const TNT_DISABLED_MESSAGE = "La conexión con TNT todavía no está activa en esta app.";
export const NO_CONTACT_MESSAGE =
  "No tienes un email registrado en TNT, así que no podemos enviarte el código. Acércate a recepción para actualizar tus datos.";
const ALREADY_LINKED_MESSAGE = "Esta membresía ya está vinculada a otra cuenta. Si crees que es un error, acércate a recepción.";
/** Members cannot unlink themselves: reception asks an admin (adminUnlinkTnt). */
const OTHER_LINK_MESSAGE = "Tu cuenta ya está vinculada a otra membresía. Acércate a recepción para cambiar la membresía vinculada.";

/** Spanish message for a TNT failure (never includes request data). */
export function tntErrorMessage(error: unknown, notFound = "No encontramos tu membresía en TNT."): string {
  if (!isTntError(error)) return "Algo salió mal. Inténtalo de nuevo.";
  switch (error.kind) {
    case "disabled":
      return TNT_DISABLED_MESSAGE;
    case "not_found":
      return notFound;
    case "no_contact":
      return NO_CONTACT_MESSAGE;
    case "rate_limited":
      return "Demasiados intentos. Espera unos minutos y vuelve a probar.";
    case "otp_invalid":
      return "El código no es correcto o ya venció.";
    case "forbidden":
      return "TNT no permite esta operación.";
    default:
      return TNT_UNAVAILABLE_MESSAGE;
  }
}

export async function getActiveLink(userId: string, db: DbExecutor = getDb()): Promise<TntMemberLinkRow | null> {
  const [row] = await db
    .select()
    .from(tntMemberLinks)
    .where(and(eq(tntMemberLinks.userId, userId), isNull(tntMemberLinks.revokedAt)))
    .limit(1);
  return row ?? null;
}

/** Which of `userIds` have an active (not revoked) TNT link, in one query. */
export async function listLinkedUserIds(userIds: readonly string[], db: DbExecutor = getDb()): Promise<Set<string>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Set();
  const rows = await db
    .select({ userId: tntMemberLinks.userId })
    .from(tntMemberLinks)
    .where(and(inArray(tntMemberLinks.userId, ids), isNull(tntMemberLinks.revokedAt)));
  return new Set(rows.map((r) => r.userId));
}

/** Creates the link (idempotent for the same member) and delivers routines a trainer prepared before. */
export async function createLink(userId: string, member: { id: string; code: string }, method: TntLinkMethod): Promise<TntMemberLinkRow> {
  try {
    return await getDb().transaction(async (tx) => {
      // Same lock as sendRoutineToMember: routines queued for this member are all delivered below.
      await lockTntMember(tx, member.id);
      const current = await getActiveLink(userId, tx);
      if (current) {
        if (current.tntMemberId === member.id) return current;
        throw new UserFacingError(OTHER_LINK_MESSAGE);
      }
      const [taken] = await tx
        .select({ id: tntMemberLinks.id })
        .from(tntMemberLinks)
        .where(and(eq(tntMemberLinks.tntMemberId, member.id), isNull(tntMemberLinks.revokedAt)))
        .limit(1);
      if (taken) throw new UserFacingError(ALREADY_LINKED_MESSAGE);
      const [row] = await tx.insert(tntMemberLinks).values({ userId, tntMemberId: member.id, memberCode: member.code, method }).returning();
      if (!row) throw new Error("Link insert returned no row");
      // A new member link imports that member's full visit history on the next sync.
      await tx.update(users).set({ visitsSyncedThrough: null, visitsSyncedAt: null }).where(eq(users.id, userId));
      await deliverPendingRoutines(tx, userId, member.id);
      return row;
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // A concurrent link won the race. Same user and member (double submit): it is done.
    const current = await getActiveLink(userId);
    if (current?.tntMemberId === member.id) return current;
    if (current) throw new UserFacingError(OTHER_LINK_MESSAGE);
    throw new UserFacingError(ALREADY_LINKED_MESSAGE);
  }
}

// ---------------------------------------------------------------------------
// (A) Email match
// ---------------------------------------------------------------------------

export interface LinkSuggestion {
  firstName: string;
  lastInitial: string;
  homeGymName: string;
}

/** The TNT member the signed-in email resolves to, for "¿Eres tú?" (null: no match / already linked / TNT off). */
export async function getLinkSuggestion(user: { id: string; email: string | null }): Promise<LinkSuggestion | null> {
  if (!user.email || getTntGateway().kind === "disabled") return null;
  if (await getActiveLink(user.id)) return null;
  try {
    const m = await getTntGateway().resolveMemberByEmail(user.email);
    return { firstName: m.firstName, lastInitial: m.lastInitial, homeGymName: m.homeGym.name };
  } catch (error) {
    if (isTntError(error, "not_found")) return null;
    throw new UserFacingError(tntErrorMessage(error));
  }
}

/** Confirms "¿Eres tú?": re-resolves the session's email with TNT (nothing from the client) and links. */
export async function confirmEmailLink(user: { id: string; email: string | null }): Promise<TntMemberLinkRow> {
  if (!user.email) throw new UserFacingError("Tu cuenta no tiene email: usa tu código de socio.");
  let member: TntMemberMatch;
  try {
    member = await getTntGateway().resolveMemberByEmail(user.email);
  } catch (error) {
    throw new UserFacingError(tntErrorMessage(error, "Tu email no coincide con ningún socio de TNT. Usa tu código de socio."));
  }
  return createLink(user.id, member, "email");
}

// ---------------------------------------------------------------------------
// (C) Member code + document → emailed code
// ---------------------------------------------------------------------------

const challengeLimiter = createRateLimiter({ limit: 5, windowMs: 15 * 60_000 });

/** Tests only. */
export const resetLinkRateLimits = () => challengeLimiter.reset();

export interface ChallengeStarted {
  maskedDestination: string;
}

/**
 * Asks TNT to email a code. `documentNumber` is passed to TNT and dropped: it is not
 * stored, logged, or included in any error.
 */
export async function startOtpChallenge(
  userId: string,
  raw: { code: unknown; documentType: unknown; documentNumber: unknown },
  now: Date = new Date(),
): Promise<ChallengeStarted> {
  const code = normalizeMemberCode(String(raw.code ?? ""));
  if (!code) throw new UserFacingError("Escribe tu código de socio tal como aparece en tu carné.");
  if (!isDocumentType(raw.documentType)) throw new UserFacingError("Elige el tipo de documento.");
  const documentNumber = normalizeDocumentNumber(raw.documentType, String(raw.documentNumber ?? ""));
  if (!documentNumber) throw new UserFacingError(raw.documentType === "dni" ? "El DNI tiene 8 dígitos." : "Revisa el número de documento.");
  if (await getActiveLink(userId)) throw new UserFacingError("Tu cuenta ya está vinculada a TNT.");
  if (!challengeLimiter.hit(userId, now.getTime())) throw new UserFacingError("Demasiados intentos. Espera unos minutos y vuelve a probar.");

  let challenge;
  try {
    challenge = await getTntGateway().requestLinkChallenge({ code, documentType: raw.documentType, documentNumber });
  } catch (error) {
    // Same message for a wrong code or document (TNT answers generically too).
    throw new UserFacingError(tntErrorMessage(error, "No encontramos un socio con esos datos. Revisa el código y el documento."));
  }
  const values = {
    challengeId: challenge.challengeId,
    memberCode: code,
    maskedDestination: challenge.maskedDestination,
    attempts: 0,
    createdAt: now,
    expiresAt: challengeExpiry(now, challenge.expiresAt),
  };
  await getDb()
    .insert(tntLinkChallenges)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: tntLinkChallenges.userId, set: values });
  return { maskedDestination: challenge.maskedDestination };
}

/** Our expiry of a challenge: CHALLENGE_TTL_MINUTES, or TNT's own expiry when it is earlier. */
function challengeExpiry(now: Date, tntExpiresAt: string | undefined): Date {
  const ours = new Date(now.getTime() + CHALLENGE_TTL_MINUTES * 60_000);
  const theirs = tntExpiresAt ? new Date(tntExpiresAt) : null;
  return theirs && !Number.isNaN(theirs.getTime()) && theirs > now && theirs < ours ? theirs : ours;
}

/** The open challenge of the user (masked destination only), for the form after a reload. */
export async function getOpenChallenge(userId: string, now: Date = new Date()): Promise<ChallengeStarted | null> {
  const [row] = await getDb().select().from(tntLinkChallenges).where(eq(tntLinkChallenges.userId, userId)).limit(1);
  if (!row || row.expiresAt <= now) return null;
  return { maskedDestination: row.maskedDestination };
}

export async function cancelOtpChallenge(userId: string): Promise<void> {
  await getDb().delete(tntLinkChallenges).where(eq(tntLinkChallenges.userId, userId));
}

/**
 * Verifies the emailed code of the user's own challenge and links. Each try reserves one
 * of the MAX_OTP_ATTEMPTS atomically (a single conditional UPDATE) before TNT is asked,
 * so parallel requests cannot get more guesses than the cap.
 */
export async function verifyOtpChallenge(userId: string, rawOtp: unknown, now: Date = new Date()): Promise<TntMemberLinkRow> {
  const otp = normalizeOtp(String(rawOtp ?? ""));
  if (!otp) throw new UserFacingError("El código tiene 6 dígitos.");
  const db = getDb();
  const [reserved] = await db
    .update(tntLinkChallenges)
    .set({ attempts: sql`${tntLinkChallenges.attempts} + 1` })
    .where(
      and(
        eq(tntLinkChallenges.userId, userId),
        lt(tntLinkChallenges.attempts, MAX_OTP_ATTEMPTS),
        gt(tntLinkChallenges.expiresAt, now),
      ),
    )
    .returning({ challengeId: tntLinkChallenges.challengeId, memberCode: tntLinkChallenges.memberCode });
  if (!reserved) {
    const [challenge] = await db
      .select({ expiresAt: tntLinkChallenges.expiresAt })
      .from(tntLinkChallenges)
      .where(eq(tntLinkChallenges.userId, userId))
      .limit(1);
    await cancelOtpChallenge(userId);
    if (!challenge || challenge.expiresAt <= now) throw new UserFacingError("El código venció. Vuelve a ingresar tus datos para recibir otro.");
    throw new UserFacingError("Demasiados códigos incorrectos. Vuelve a ingresar tus datos para recibir otro.");
  }
  let memberId: string;
  try {
    ({ memberId } = await getTntGateway().verifyLinkChallenge({ challengeId: reserved.challengeId, otp }));
  } catch (error) {
    throw new UserFacingError(tntErrorMessage(error));
  }
  const link = await createLink(userId, { id: memberId, code: reserved.memberCode }, "otp");
  await cancelOtpChallenge(userId);
  return link;
}

// ---------------------------------------------------------------------------
// Unlink
// ---------------------------------------------------------------------------

/** Ends the user's active link inside `tx` (history kept) and forgets the cached membership. */
async function revokeLink(tx: DbExecutor, userId: string, now: Date): Promise<TntMemberLinkRow | null> {
  const [revoked] = await tx
    .update(tntMemberLinks)
    .set({ revokedAt: now })
    .where(and(eq(tntMemberLinks.userId, userId), isNull(tntMemberLinks.revokedAt)))
    .returning();
  await tx.delete(tntMembershipCache).where(eq(tntMembershipCache.userId, userId));
  await tx.delete(tntLinkChallenges).where(eq(tntLinkChallenges.userId, userId));
  return revoked ?? null;
}

/** Ends the link (history kept) and forgets the cached membership. Members have no way to call it. */
export async function unlinkTnt(userId: string, now: Date = new Date()): Promise<void> {
  await getDb().transaction((tx) => revokeLink(tx, userId, now).then(() => undefined));
}

// ---------------------------------------------------------------------------
// Admin support: find and end a member's link (e.g. a wrong link), audited
// ---------------------------------------------------------------------------

export interface AdminLinkedAccount {
  userId: string;
  name: string | null;
  email: string | null;
  memberCode: string;
  linkedAt: Date;
}

function requireAdmin(actor: { isAdmin: boolean }): void {
  if (!actor.isAdmin) throw new UserFacingError("Solo un administrador puede desvincular socios.");
}

/** The active link of the account with this email, or of this TNT member code (null when none). */
export async function findLinkedAccountForAdmin(actor: { isAdmin: boolean }, rawQuery: string): Promise<AdminLinkedAccount | null> {
  requireAdmin(actor);
  const query = String(rawQuery ?? "").trim();
  const email = query.includes("@") ? normalizeEmail(query) : null;
  if (email !== null && !isValidEmail(email)) throw new UserFacingError("Escribe un email válido o un código de socio.");
  const code = email === null ? normalizeMemberCode(query) : null;
  if (email === null && !code) throw new UserFacingError("Escribe un email válido o un código de socio.");
  const [row] = await getDb()
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      memberCode: tntMemberLinks.memberCode,
      linkedAt: tntMemberLinks.linkedAt,
    })
    .from(tntMemberLinks)
    .innerJoin(users, eq(users.id, tntMemberLinks.userId))
    .where(and(isNull(tntMemberLinks.revokedAt), email !== null ? eq(users.email, email) : eq(tntMemberLinks.memberCode, code!)))
    .limit(1);
  return row ?? null;
}

/**
 * Admin support action: ends `userId`'s TNT link (history kept, cached membership cleared)
 * and writes an admin_audit_log row with the TNT member id and code. The person can link
 * again afterwards (for example to the right membership).
 */
export async function adminUnlinkTnt(actor: { id: string; isAdmin: boolean }, userId: string, now: Date = new Date()): Promise<void> {
  requireAdmin(actor);
  if (!/^[0-9a-f-]{36}$/i.test(String(userId))) throw new UserFacingError("Esa cuenta no tiene una membresía vinculada.");
  await getDb().transaction(async (tx) => {
    const revoked = await revokeLink(tx, userId, now);
    if (!revoked) throw new UserFacingError("Esa cuenta no tiene una membresía vinculada.");
    await tx.insert(adminAuditLog).values({
      actorUserId: actor.id,
      targetUserId: userId,
      action: "tnt_unlink",
      details: { tntMemberId: revoked.tntMemberId, memberCode: revoked.memberCode },
      at: now,
    });
  });
}
