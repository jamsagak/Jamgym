import { describe, expect, it } from "vitest";
import { streakAchievements, trainingStreak } from "./streak";

// 2026-12-07 is a Monday. Routine: Monday, Wednesday, Friday.
const MWF = [1, 3, 5];
const base = { scheduledDays: MWF, routineStartedOn: "2026-11-01" };

describe("trainingStreak", () => {
  it("counts consecutive scheduled days completed; rest days never break it", () => {
    expect(
      trainingStreak({ ...base, today: "2026-12-07", trainedDates: ["2026-12-07", "2026-12-04", "2026-12-02", "2026-11-30"] }),
    ).toBe(4);
  });

  it("today pending (scheduled, not trained yet) does not break it", () => {
    expect(trainingStreak({ ...base, today: "2026-12-07", trainedDates: ["2026-12-04", "2026-12-02"] })).toBe(2);
  });

  it("a missed scheduled day resets it", () => {
    // Wednesday 2026-12-02 missed.
    expect(trainingStreak({ ...base, today: "2026-12-07", trainedDates: ["2026-12-07", "2026-12-04", "2026-11-30"] })).toBe(2);
    // Last Friday missed and today not trained yet → 0.
    expect(trainingStreak({ ...base, today: "2026-12-07", trainedDates: ["2026-12-02"] })).toBe(0);
  });

  it("days before the routine existed never break it", () => {
    expect(
      trainingStreak({
        scheduledDays: MWF,
        routineStartedOn: "2026-12-02",
        today: "2026-12-07",
        trainedDates: ["2026-12-07", "2026-12-04", "2026-12-02"],
      }),
    ).toBe(3);
    expect(
      trainingStreak({ scheduledDays: MWF, routineStartedOn: "2026-12-05", today: "2026-12-06", trainedDates: [] }),
    ).toBe(0);
  });

  it("training on a rest day neither adds nor breaks when no scheduled day was missed", () => {
    expect(
      trainingStreak({ ...base, today: "2026-12-06", trainedDates: ["2026-12-06", "2026-12-04", "2026-12-02", "2026-11-30"] }),
    ).toBe(3);
  });

  it("a session moved to another day of the same week is not a miss (GAM-7)", () => {
    // Wednesday 2026-12-02 was trained on Thursday instead; Monday and Friday as planned.
    expect(
      trainingStreak({ ...base, today: "2026-12-07", trainedDates: ["2026-12-07", "2026-12-04", "2026-12-03", "2026-11-30"] }),
    ).toBe(4);
    // Moved earlier in the week works the same (Tuesday instead of Wednesday).
    expect(trainingStreak({ ...base, today: "2026-12-04", trainedDates: ["2026-12-04", "2026-12-01", "2026-11-30"] })).toBe(3);
    // One extra day covers one missed day only: two misses in the week still break it.
    expect(
      trainingStreak({ ...base, today: "2026-12-07", trainedDates: ["2026-12-07", "2026-12-05"] }),
    ).toBe(2);
    // An extra day in another week does not cover a miss.
    expect(trainingStreak({ ...base, today: "2026-12-07", trainedDates: ["2026-12-07", "2026-12-04", "2026-11-29"] })).toBe(2);
  });

  it("moving a training day in the routine does not break past weeks (GAM-7)", () => {
    // The routine moved Wednesday to Thursday: past Wednesdays are now unscheduled extras.
    const moved = { scheduledDays: [1, 4, 5], routineStartedOn: "2026-11-01" };
    expect(
      trainingStreak({ ...moved, today: "2026-12-07", trainedDates: ["2026-12-07", "2026-12-04", "2026-12-02", "2026-11-30", "2026-11-27", "2026-11-25", "2026-11-23"] }),
    ).toBe(7);
  });

  it("switching routines keeps the streak: earlier days follow the previous routine (GAM-7)", () => {
    // Monday/Wednesday/Friday until Thursday 2026-12-03, then Tuesday/Thursday/Saturday.
    const input = {
      scheduledDays: [2, 4, 6],
      routineStartedOn: "2026-12-03",
      previous: [{ days: MWF, from: "2026-11-01", until: "2026-12-03" }],
    };
    expect(
      trainingStreak({ ...input, today: "2026-12-05", trainedDates: ["2026-12-05", "2026-12-03", "2026-12-02", "2026-11-30", "2026-11-27"] }),
    ).toBe(5);
    // A miss under the previous routine still ends it.
    expect(trainingStreak({ ...input, today: "2026-12-05", trainedDates: ["2026-12-05", "2026-12-03", "2026-11-30"] })).toBe(2);
    // Without the previous routine the walk stops at the switch.
    expect(trainingStreak({ ...input, previous: [], today: "2026-12-05", trainedDates: ["2026-12-05", "2026-12-03", "2026-12-02"] })).toBe(2);
  });

  it("no routine days → 0", () => {
    expect(trainingStreak({ ...base, scheduledDays: [], today: "2026-12-07", trainedDates: ["2026-12-07"] })).toBe(0);
  });
});

describe("streakAchievements", () => {
  it("unlocks every milestone reached (3, 7, 14, 30), idempotent codes", () => {
    expect(streakAchievements(2)).toEqual([]);
    expect(streakAchievements(3).map((a) => a.code)).toEqual(["streak:3"]);
    expect(streakAchievements(15).map((a) => a.code)).toEqual(["streak:3", "streak:7", "streak:14"]);
    expect(streakAchievements(30).at(-1)).toMatchObject({ code: "streak:30", xp: 300, exerciseId: null });
  });
});
