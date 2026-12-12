/**
 * What TNT says about a signed-in email: is it an active member, an active staff user?
 * Used by the invite gate (an active member or staff counts as invited), the
 * "¿Eres tú?" link suggestion and the trainer role. Results are cached briefly in
 * tnt_identity_checks (ids and flags only).
 *
 * Fail closed: when TNT is down, an unknown email is NOT let in. A positive answer
 * from the last week still counts, and people who are invited, linked or trainers
 * never depend on TNT to get in (see users/service.ts hasAccess).
 */
import { eq } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { tntIdentityChecks } from "@/db/schema";
import { normalizeEmail } from "@/lib/auth";
import { getTntGateway } from "./gateway";
import { isTntError, type TntMemberMatch, type TntStaff } from "./port";

/** A cached answer is reused for this long before asking TNT again. */
export const IDENTITY_FRESH_MS = 10 * 60_000;
/** While TNT is unreachable, a previous positive answer keeps counting this long. */
export const IDENTITY_GRACE_MS = 7 * 24 * 3_600_000;

export interface TntIdentity {
  memberId: string | null;
  memberActive: boolean;
  staffId: string | null;
  staffActive: boolean;
  staffRole: string | null;
  checkedAt: Date;
}

export interface TntIdentityLookup {
  identity: TntIdentity;
  /** The full records from this lookup (only when TNT was asked now). */
  member: TntMemberMatch | null;
  staff: TntStaff | null;
}

const isActiveStatus = (status: string) => status.trim().toLowerCase() === "active";

async function orNull<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    if (isTntError(error, "not_found")) return null;
    throw error;
  }
}

/** Asks TNT now (member + staff) and stores the answer. Throws a TntError when TNT cannot answer. */
export async function refreshTntIdentity(rawEmail: string, db: DbExecutor = getDb(), now: Date = new Date()): Promise<TntIdentityLookup> {
  const email = normalizeEmail(rawEmail);
  const gateway = getTntGateway();
  const [member, staff] = await Promise.all([orNull(gateway.resolveMemberByEmail(email)), orNull(gateway.resolveStaffByEmail(email))]);
  const identity: TntIdentity = {
    memberId: member?.id ?? null,
    memberActive: !!member && isActiveStatus(member.status),
    staffId: staff?.id ?? null,
    staffActive: !!staff?.active,
    staffRole: staff?.role ?? null,
    checkedAt: now,
  };
  await db
    .insert(tntIdentityChecks)
    .values({ email, ...identity })
    .onConflictDoUpdate({ target: tntIdentityChecks.email, set: { ...identity } });
  return { identity, member, staff };
}

export async function getCachedTntIdentity(rawEmail: string, db: DbExecutor = getDb()): Promise<TntIdentity | null> {
  const [row] = await db.select().from(tntIdentityChecks).where(eq(tntIdentityChecks.email, normalizeEmail(rawEmail))).limit(1);
  if (!row) return null;
  const { email: _email, ...identity } = row;
  void _email;
  return identity;
}

export type TntGateDecision = "allowed" | "denied" | "unavailable";

const grants = (identity: TntIdentity) => identity.memberActive || identity.staffActive;

/**
 * Invite gate through TNT: "allowed" when the email is an active member or active
 * staff; "unavailable" when TNT cannot answer and there is no recent positive answer
 * (the caller denies: fail closed); "denied" otherwise (also when TNT is not configured).
 */
export async function tntGateForEmail(rawEmail: string, db: DbExecutor = getDb(), now: Date = new Date()): Promise<TntGateDecision> {
  if (getTntGateway().kind === "disabled") return "denied";
  const cached = await getCachedTntIdentity(rawEmail, db);
  if (cached && now.getTime() - cached.checkedAt.getTime() < IDENTITY_FRESH_MS) return grants(cached) ? "allowed" : "denied";
  try {
    const { identity } = await refreshTntIdentity(rawEmail, db, now);
    return grants(identity) ? "allowed" : "denied";
  } catch (error) {
    if (!isTntError(error) || error.kind === "invalid") {
      console.warn("[tnt] identity check failed:", isTntError(error) ? error.kind : "error");
    }
    if (cached && grants(cached) && now.getTime() - cached.checkedAt.getTime() < IDENTITY_GRACE_MS) return "allowed";
    return "unavailable";
  }
}
