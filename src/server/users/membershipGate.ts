/**
 * Membership access gate (server side): gathers the facts and lets the pure rule in
 * domain/membershipGate.ts decide. Evaluated once per request by resolveCurrentUser,
 * so every page, server action and API route that needs a user goes through it.
 *
 * - Bypass: admins / owner, an active trainer role (getTrainerContext: re-verified every
 *   24 h, 72 h grace while TNT is down), active TNT staff (re-asked when the identity
 *   check is older than 24 h; 72 h grace while TNT is down), and manual invites (testers).
 * - Linked members: TNT's `membership.isCurrent` (cached 12 min; when stale, a current
 *   verdict within the 24 h grace is used at once and refreshed after the response,
 *   anything else is asked inline; 24 h grace while TNT is unreachable).
 * - Unlinked people whose email TNT resolves to a member must link first.
 * Nothing is ever deleted: a blocked member keeps all their data.
 */
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { invites } from "@/db/schema";
import { decideMembershipGate, type MembershipGateDecision } from "@/domain/membershipGate";
import type { TntMembershipSnapshot } from "@/domain/tntMembership";
import { normalizeEmail } from "@/lib/auth";
import { getTntGateway } from "../tnt/gateway";
import { getCachedTntIdentity, refreshTntIdentity, type TntIdentity } from "../tnt/identity";
import { isTntError } from "../tnt/port";
import { getTrainerContext } from "../trainer/profiles";
import { getActiveLink } from "../tnt/links";
import { checkMembershipForGate } from "../tnt/membership";

export interface MembershipGateResult {
  decision: MembershipGateDecision;
  /** Last TNT summary of a linked member (sede, plan), for the blocking screen. */
  snapshot: TntMembershipSnapshot | null;
}

export interface GateSubject {
  id: string;
  email: string | null;
  isAdmin: boolean;
}

/** A cached "active TNT staff" answer counts this long; after that TNT is asked again. */
export const STAFF_BYPASS_FRESH_MS = 24 * 3_600_000;
/** While TNT cannot answer, a cached "active TNT staff" answer keeps counting this long. */
export const STAFF_BYPASS_GRACE_MS = 72 * 3_600_000;

/**
 * Whether the email is active TNT staff for the bypass: the cached identity check while it
 * is younger than STAFF_BYPASS_FRESH_MS, otherwise TNT is asked now (and the answer stored);
 * when TNT cannot answer, the cached positive answer counts only within STAFF_BYPASS_GRACE_MS.
 */
async function isActiveTntStaff(email: string, cached: TntIdentity | null, now: Date): Promise<boolean> {
  if (!cached?.staffActive) return false;
  const age = now.getTime() - cached.checkedAt.getTime();
  if (age < STAFF_BYPASS_FRESH_MS) return true;
  try {
    return (await refreshTntIdentity(email, getDb(), now)).identity.staffActive;
  } catch (error) {
    if (!isTntError(error) || error.kind === "invalid") console.warn("[tnt] staff re-check failed:", isTntError(error) ? error.kind : "error");
    return age < STAFF_BYPASS_GRACE_MS;
  }
}

/** Admin / owner, active trainer, active TNT staff or manual invite: never gated by the membership. */
async function hasBypass(user: GateSubject, now: Date): Promise<boolean> {
  if (user.isAdmin) return true;
  const db = getDb();
  const email = user.email ? normalizeEmail(user.email) : null;
  const [[invite], identity] = await Promise.all([
    email ? db.select({ id: invites.id }).from(invites).where(eq(invites.email, email)).limit(1) : Promise.resolve([]),
    email ? getCachedTntIdentity(email, db) : Promise.resolve(null),
  ]);
  if (invite) return true;
  // Same rule as the trainer workspace: re-verified every 24 h, 72 h grace while TNT is down.
  if (await getTrainerContext({ id: user.id, email: user.email, name: null }, now)) return true;
  return !!email && (await isActiveTntStaff(email, identity, now));
}

export async function evaluateMembershipGate(user: GateSubject, now: Date = new Date()): Promise<MembershipGateResult> {
  const tntEnabled = getTntGateway().kind !== "disabled";
  if (!tntEnabled || (await hasBypass(user, now))) {
    return { decision: decideMembershipGate({ bypass: tntEnabled, tntEnabled, linked: false, unlinkedTntMember: false, check: null, now }), snapshot: null };
  }

  const link = await getActiveLink(user.id);
  if (!link) {
    const identity = user.email ? await getCachedTntIdentity(user.email) : null;
    const decision = decideMembershipGate({ bypass: false, tntEnabled, linked: false, unlinkedTntMember: !!identity?.memberId, check: null, now });
    return { decision, snapshot: null };
  }

  const { check, snapshot } = await checkMembershipForGate(user.id, link.tntMemberId, now);
  return { decision: decideMembershipGate({ bypass: false, tntEnabled, linked: true, unlinkedTntMember: false, check, now }), snapshot };
}
