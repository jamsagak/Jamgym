import { describe, expect, it } from "vitest";
import { achievementVisible, appearsInGymRankings, decideProfileAccess, DEFAULT_PRIVACY, sharesActivity, type PrivacySettings, type Relation } from "./privacy";

const ALL_ON: PrivacySettings = { ...DEFAULT_PRIVACY, shareBodyWeight: true };

describe("decideProfileAccess", () => {
  it("defaults: friends see routine, achievements and workouts, but not body data", () => {
    expect(DEFAULT_PRIVACY.shareBodyWeight).toBe(false);
    expect(decideProfileAccess("friends", DEFAULT_PRIVACY)).toEqual({
      found: true,
      stats: true,
      routine: true,
      achievements: true,
      workouts: true,
      bodyWeightTrend: false,
      privateActivity: false,
    });
  });

  it("the body weight trend needs the explicit opt-in", () => {
    expect(decideProfileAccess("friends", ALL_ON).bodyWeightTrend).toBe(true);
  });

  it("each toggle hides its section from friends", () => {
    const access = decideProfileAccess("friends", { ...DEFAULT_PRIVACY, shareRoutine: false, shareAchievements: false, shareWorkouts: false });
    expect(access).toMatchObject({ found: true, stats: true, routine: false, achievements: false, workouts: false });
  });

  it("'nobody' hides all activity, even with every toggle on", () => {
    const access = decideProfileAccess("friends", { ...ALL_ON, activityVisibility: "nobody" });
    expect(access).toEqual({
      found: true,
      stats: false,
      routine: false,
      achievements: false,
      workouts: false,
      bodyWeightTrend: false,
      privateActivity: true,
    });
  });

  it.each<Relation>(["none", "request_sent", "request_received", "blocking"])(
    "%s: only the basic card (name, avatar, username), whatever the settings",
    (relation) => {
      expect(decideProfileAccess(relation, ALL_ON)).toEqual({
        found: true,
        stats: false,
        routine: false,
        achievements: false,
        workouts: false,
        bodyWeightTrend: false,
        privateActivity: false,
      });
    },
  );

  it("a person who blocked the viewer does not exist for them", () => {
    expect(decideProfileAccess("blocked_by", ALL_ON).found).toBe(false);
    expect(decideProfileAccess("blocked_by", ALL_ON).stats).toBe(false);
  });

  it("self sees the same as a friend (preview)", () => {
    expect(decideProfileAccess("self", DEFAULT_PRIVACY)).toEqual(decideProfileAccess("friends", DEFAULT_PRIVACY));
  });

  it("never exposes fields beyond the known sections", () => {
    expect(Object.keys(decideProfileAccess("friends", ALL_ON)).sort()).toEqual(
      ["achievements", "bodyWeightTrend", "found", "privateActivity", "routine", "stats", "workouts"].sort(),
    );
  });
});

describe("achievementVisible", () => {
  const friend = decideProfileAccess("friends", DEFAULT_PRIVACY);
  it("lists ordinary achievements when achievements are shared", () => {
    expect(achievementVisible("first_workout", friend)).toBe(true);
    expect(achievementVisible("streak:7", friend)).toBe(true);
    expect(achievementVisible("mission:2026-W50:train_days", friend)).toBe(true);
  });
  it("records follow the workouts toggle", () => {
    expect(achievementVisible("pr_weight:abc", friend)).toBe(true);
    expect(achievementVisible("pr_weight:abc", { ...friend, workouts: false })).toBe(false);
  });
  it("the steps mission (watch data) follows the body opt-in", () => {
    expect(achievementVisible("mission:2026-W50:steps", friend)).toBe(false);
    expect(achievementVisible("mission:2026-W50:steps", { ...friend, bodyWeightTrend: true })).toBe(true);
  });
  it.each(["duo:2026-12-09", "duos:5", "challenge:abc", "ranking_week_1:2026-W50", "ranking_month_branch_1:2026-11", "mission:2026-W50:train_together"])(
    "train-together achievement %s follows the workouts toggle",
    (code) => {
      expect(achievementVisible(code, friend)).toBe(true);
      expect(achievementVisible(code, { ...friend, workouts: false })).toBe(false);
      expect(achievementVisible(code, { ...friend, achievements: false })).toBe(false);
    },
  );
  it("nothing without the achievements toggle", () => {
    expect(achievementVisible("first_workout", { ...friend, achievements: false })).toBe(false);
  });
});

describe("sharesActivity", () => {
  it("is false when activity is private", () => {
    expect(sharesActivity(DEFAULT_PRIVACY)).toBe(true);
    expect(sharesActivity({ ...DEFAULT_PRIVACY, activityVisibility: "nobody" })).toBe(false);
  });
});

describe("appearsInGymRankings", () => {
  it("is on by default, off with activity 'nobody' or the opt-out", () => {
    expect(DEFAULT_PRIVACY.showInGymRankings).toBe(true);
    expect(appearsInGymRankings(DEFAULT_PRIVACY)).toBe(true);
    expect(appearsInGymRankings({ ...DEFAULT_PRIVACY, showInGymRankings: false })).toBe(false);
    expect(appearsInGymRankings({ ...DEFAULT_PRIVACY, activityVisibility: "nobody" })).toBe(false);
  });
});
