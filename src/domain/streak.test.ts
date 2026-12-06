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

  it("training on a rest day neither adds nor breaks", () => {
    expect(trainingStreak({ ...base, today: "2026-12-06", trainedDates: ["2026-12-06", "2026-12-04"] })).toBe(1);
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
