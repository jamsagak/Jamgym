/**
 * Coach entitlement: whether a person may use the AI coach. Today everyone is
 * "enabled" unless an admin switched it off; "plan" is reserved for a future paid
 * add-on (the coach follows a subscription instead of this flag). Pure, no DB.
 *
 * Trainer features never depend on this: trainers work with routines, templates and
 * member data, never with the coach.
 */

export const COACH_ACCESS = ["enabled", "disabled", "plan"] as const;
export type CoachAccess = (typeof COACH_ACCESS)[number];

export function parseCoachAccess(value: string | null | undefined): CoachAccess {
  return (COACH_ACCESS as readonly string[]).includes(value ?? "") ? (value as CoachAccess) : "enabled";
}

/**
 * Whether the coach is available to this person. Admins always have it. "plan" has no
 * billing yet, so it behaves as enabled until a subscription check replaces this line.
 */
export function hasCoachEntitlement(person: { coachAccess: CoachAccess; isAdmin: boolean }): boolean {
  if (person.isAdmin) return true;
  return person.coachAccess !== "disabled";
}
