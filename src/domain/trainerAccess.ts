/**
 * Trainer rules (pure, no DB): when the trainer role must be re-verified with TNT,
 * whether a trainer may open a member, and who sees a routine template.
 *
 * Members sign a physical TNT contract and trainers are TNT staff, so there is no
 * consent prompt; the scope is decided by TNT (plan access / assigned trainer /
 * package) at every lookup, and the app re-asks TNT before every view or change.
 */

/** The trainer role is re-verified with TNT at sign-in and at least this often. */
export const TRAINER_REVERIFY_HOURS = 24;
/** While TNT is unreachable, a TNT-granted trainer keeps working this long after the last verification. */
export const TRAINER_OFFLINE_GRACE_HOURS = 72;
/** While TNT is unreachable, a trainer–member relationship TNT confirmed this recently still counts. */
export const RELATIONSHIP_TTL_HOURS = 24;

const HOUR = 3_600_000;

export interface TrainerProfileState {
  source: "tnt" | "admin";
  verifiedAt: Date;
  revokedAt: Date | null;
}

export type TrainerRoleState = "none" | "revoked" | "active" | "needs_reverify";

export function trainerRoleState(profile: TrainerProfileState | null, now: Date): TrainerRoleState {
  if (!profile) return "none";
  if (profile.revokedAt) return "revoked";
  // Manual grants (testing) are not backed by TNT: they last until an admin revokes them.
  if (profile.source === "admin") return "active";
  return now.getTime() - profile.verifiedAt.getTime() < TRAINER_REVERIFY_HOURS * HOUR ? "active" : "needs_reverify";
}

/** TNT could not be reached for the re-verification: keep working only inside the grace window. */
export function withinOfflineGrace(profile: TrainerProfileState, now: Date): boolean {
  return !profile.revokedAt && now.getTime() - profile.verifiedAt.getTime() < TRAINER_OFFLINE_GRACE_HOURS * HOUR;
}

/** What TNT's staff record means for the trainer role. */
export function staffGrantsTrainer(staff: { role: string; active: boolean } | null): boolean {
  return !!staff && staff.active && staff.role.trim().toLowerCase() === "trainer";
}

export function relationshipIsFresh(verifiedAt: Date, now: Date): boolean {
  return now.getTime() - verifiedAt.getTime() < RELATIONSHIP_TTL_HOURS * HOUR;
}

/**
 * Whether a trainer may open (view or change) a member right now. TNT is the scope
 * authority: its trainer/member-lookup follows the member's PLAN access (members may
 * train at several sedes; the home sede alone grants nothing), the assigned trainer,
 * or an external trainer's package. The app never second-guesses it with sedes of its
 * own; it only needs the relationship TNT allowed before and a fresh answer:
 * - "allowed": TNT allows it now;
 * - "denied": TNT now says out of scope (or unknown): forget the relationship and audit;
 * - while TNT is unreachable, a relationship TNT confirmed in the last
 *   RELATIONSHIP_TTL_HOURS still counts ("allowed_cached"); older → "unavailable".
 */
export type TrainerScopeDecision = "allowed" | "allowed_cached" | "denied" | "no_relationship" | "unavailable";

export function trainerScopeDecision(input: {
  /** When TNT last allowed this trainer–member pair (null: never looked up). */
  relationshipVerifiedAt: Date | null;
  /** TNT's answer now. */
  lookup: "allowed" | "denied" | "unreachable";
  now: Date;
}): TrainerScopeDecision {
  if (!input.relationshipVerifiedAt) return "no_relationship";
  if (input.lookup === "allowed") return "allowed";
  if (input.lookup === "denied") return "denied";
  return relationshipIsFresh(input.relationshipVerifiedAt, input.now) ? "allowed_cached" : "unavailable";
}

/** A template is visible to its owner, and to trainers of the sedes it is shared with. */
export function templateVisibleTo(
  template: { ownerUserId: string; shared: boolean; sharedGymIds: readonly string[] },
  viewer: { userId: string; gymIds: readonly string[] },
): boolean {
  if (template.ownerUserId === viewer.userId) return true;
  return template.shared && template.sharedGymIds.some((id) => viewer.gymIds.includes(id));
}

/**
 * The sedes of a member's plan on the trainer card: the first `max` names, then "+N"
 * (an all-sedes plan lists every sede). Null when the member has no current plan.
 */
export function accessGymsLabel(names: readonly string[], max = 3): string | null {
  if (!names.length) return null;
  const shown = names.slice(0, max).join(" · ");
  return names.length > max ? `${shown} +${names.length - max}` : shown;
}

/**
 * TNT's `membershipActive` on the trainer card. It is false while a freeze covers today
 * (the member is still current and keeps the app), so it is phrased as what it means:
 * whether reception lets the member in today, not whether the membership is valid.
 */
export function entryTodayChip(membershipActive: boolean): { label: string; tone: "success" | "warning" } {
  return membershipActive ? { label: "Puede entrar hoy", tone: "success" } : { label: "No puede entrar hoy", tone: "warning" };
}
