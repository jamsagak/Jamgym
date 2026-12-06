import { describe, expect, it } from "vitest";
import { computeWeeklyMissions, missionAchievements } from "./missions";

const base = {
  daysPerWeek: 3,
  trainedDates: [],
  prsThisWeek: 0,
  cardioSessionsThisWeek: 0,
  todayRoutineExerciseIds: [],
  todayLoggedExerciseIds: [],
};

describe("steps mission", () => {
  it("is shown only when steps data exists", () => {
    expect(computeWeeklyMissions(base).map((m) => m.id)).not.toContain("steps");
    expect(computeWeeklyMissions({ ...base, stepsThisWeek: null }).map((m) => m.id)).not.toContain("steps");
    expect(computeWeeklyMissions({ ...base, stepsThisWeek: [] }).find((m) => m.id === "steps")).toMatchObject({ progress: 0, target: 4 });
  });

  it("counts days with 7,000+ steps and completes at 4", () => {
    const three = computeWeeklyMissions({ ...base, stepsThisWeek: [7000, 6999, 12000, 8000, 300] }).find((m) => m.id === "steps");
    expect(three).toMatchObject({ progress: 3, completed: false });
    const missions = computeWeeklyMissions({ ...base, stepsThisWeek: [7000, 7100, 12000, 8000, 9000] });
    expect(missions.find((m) => m.id === "steps")).toMatchObject({ progress: 4, completed: true });
    expect(missionAchievements("2026-W49", missions).map((a) => a.code)).toEqual(["mission:2026-W49:steps"]);
  });
});
