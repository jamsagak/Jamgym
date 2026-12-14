/**
 * Friends privacy: the ONE decision of what a viewer may see of another person.
 * Pure (no DB): the server layer (src/server/social/access.ts) resolves the relation
 * and the target's settings, calls decideProfileAccess, and only then reads data.
 *
 * Never exposed to friends, whatever the settings: body fat, injuries, sleep, heart
 * rate, steps, sex, birth year, height, coach notes and coach chat. With the explicit
 * body opt-in, friends see the body WEIGHT TREND only.
 *
 * TNT trainers are not friends: they reach a member's training profile through a
 * separate, audited path scoped by sede (domain/trainerAccess.ts, server/trainer/scope.ts),
 * and never see the coach chat or the coach's notes.
 */

import { isTogetherAchievementCode } from "./together";

export const ACTIVITY_VISIBILITY = ["friends", "nobody"] as const;
export type ActivityVisibility = (typeof ACTIVITY_VISIBILITY)[number];

export interface PrivacySettings {
  /** Who can see my activity (level, streak, routine, achievements, workouts). */
  activityVisibility: ActivityVisibility;
  shareRoutine: boolean;
  shareAchievements: boolean;
  /** Recent workouts and personal records. */
  shareWorkouts: boolean;
  /** Body weight trend. Off by default; turning it on requires an explicit confirmation. */
  shareBodyWeight: boolean;
  /** Appears in username search. Off → people can only add you through your invite link. */
  discoverable: boolean;
  /**
   * Appears in the branch ("Tu sede") and global gym rankings, where other members see a
   * masked name ("Javier M."), the photo and the month's visit days. Off → only friends rank you.
   */
  showInGymRankings: boolean;
}

export const DEFAULT_PRIVACY: PrivacySettings = {
  activityVisibility: "friends",
  shareRoutine: true,
  shareAchievements: true,
  shareWorkouts: true,
  shareBodyWeight: false,
  discoverable: true,
  showInGymRankings: true,
};

/**
 * How the viewer relates to the profile owner. `blocking`: the viewer blocked them;
 * `blocked_by`: they blocked the viewer.
 */
export type Relation = "self" | "friends" | "request_sent" | "request_received" | "none" | "blocking" | "blocked_by";

/**
 * True when the viewer must not learn that the person exists: they turned off "Aparecer en
 * la búsqueda" and share nothing with the viewer (no friendship, request or block). Any
 * lookup by username then answers exactly like an unknown username.
 */
export function hiddenFromViewer(relation: Relation, settings: Pick<PrivacySettings, "discoverable">): boolean {
  return relation === "none" && !settings.discoverable;
}

export interface ProfileAccess {
  /** False → answer "not found" (a person who blocked you does not exist for you). */
  found: boolean;
  /** Level, XP, streak and "member since". */
  stats: boolean;
  routine: boolean;
  achievements: boolean;
  workouts: boolean;
  bodyWeightTrend: boolean;
  /** The activity is hidden by the owner's settings (show "Privado" instead of a request button). */
  privateActivity: boolean;
}

const NOTHING: Omit<ProfileAccess, "found"> = {
  stats: false,
  routine: false,
  achievements: false,
  workouts: false,
  bodyWeightTrend: false,
  privateActivity: false,
};

/**
 * What `relation` lets the viewer see of a person with `settings`.
 * - blocked_by → not found; blocking / not friends / pending → only name, avatar and username.
 * - friends → what the owner shares (nothing when activity is "nobody").
 * - self → the same as a friend (a preview of how friends see you).
 */
export function decideProfileAccess(relation: Relation, settings: PrivacySettings): ProfileAccess {
  if (relation === "blocked_by") return { found: false, ...NOTHING };
  if (relation !== "friends" && relation !== "self") return { found: true, ...NOTHING };
  if (settings.activityVisibility === "nobody") return { found: true, ...NOTHING, privateActivity: true };
  return {
    found: true,
    stats: true,
    routine: settings.shareRoutine,
    achievements: settings.shareAchievements,
    workouts: settings.shareWorkouts,
    bodyWeightTrend: settings.shareBodyWeight,
    privateActivity: false,
  };
}

/**
 * Whether an achievement may be listed for a viewer with `access`. Record achievements
 * reveal lifts and train-together achievements (duo, challenge, train_together mission)
 * reveal training days: both follow the workouts toggle. The steps mission reveals
 * watch data (it follows the body opt-in).
 */
export function achievementVisible(code: string, access: Pick<ProfileAccess, "achievements" | "workouts" | "bodyWeightTrend">): boolean {
  if (!access.achievements) return false;
  if (code.startsWith("pr_") || isTogetherAchievementCode(code)) return access.workouts;
  if (code.startsWith("mission:") && code.endsWith(":steps")) return access.bodyWeightTrend;
  return true;
}

/**
 * Whether the person is listed in the sede and global gym rankings: never with activity
 * "nobody", and only while "Aparecer en rankings de sede y global" is on. The ranking query
 * (server/together/gymRankings.ts) mirrors this rule in SQL.
 */
export function appearsInGymRankings(settings: Pick<PrivacySettings, "activityVisibility" | "showInGymRankings">): boolean {
  return settings.activityVisibility !== "nobody" && settings.showInGymRankings;
}

/** Whether the person's activity may be revealed to friends at all (e.g. "X copied your routine"). */
export function sharesActivity(settings: PrivacySettings): boolean {
  return settings.activityVisibility === "friends";
}
