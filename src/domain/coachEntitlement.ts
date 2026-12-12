/**
 * Coach entitlement: whether a person may use the AI coach. The coach is off by
 * default: only admins and people an admin explicitly granted it ("granted") may use
 * it. "enabled" is the legacy column default every existing row carries, so it no
 * longer grants anything. "plan" is reserved for a future paid add-on (the coach will
 * follow a subscription) and grants nothing until billing exists. Pure, no DB.
 *
 * Trainer features never depend on this: trainers work with routines, templates and
 * member data, never with the coach.
 */

export const COACH_ACCESS = ["enabled", "disabled", "plan", "granted"] as const;
export type CoachAccess = (typeof COACH_ACCESS)[number];

export function parseCoachAccess(value: string | null | undefined): CoachAccess {
  return (COACH_ACCESS as readonly string[]).includes(value ?? "") ? (value as CoachAccess) : "enabled";
}

/** Whether an admin explicitly granted the coach to this (non-admin) person. */
export const isCoachGranted = (access: CoachAccess): boolean => access === "granted";

/** Whether the coach is available to this person: admins always, others only when granted. */
export function hasCoachEntitlement(person: { coachAccess: CoachAccess; isAdmin: boolean }): boolean {
  if (person.isAdmin) return true;
  return isCoachGranted(person.coachAccess);
}
