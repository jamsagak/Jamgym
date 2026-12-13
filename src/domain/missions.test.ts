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
    expect(missionAchievements("2026-W49", missions, "2026-12-02").map((a) => a.code)).toEqual(["mission:2026-W49:steps"]);
  });
});

describe("train_together mission", () => {
  const find = (input: Parameters<typeof computeWeeklyMissions>[0]) => computeWeeklyMissions(input).find((m) => m.id === "train_together");

  it("is hidden without an agreed session this week", () => {
    expect(find(base)).toBeUndefined();
    expect(find({ ...base, hasSessionThisWeek: false, duoSessionsThisWeek: 1 })).toBeUndefined();
  });

  it("is shown and incomplete with a session and no duo yet", () => {
    expect(find({ ...base, hasSessionThisWeek: true })).toEqual({
      id: "train_together",
      title: "Entrena con un amigo",
      description: "Registra un entreno el día que acordaste entrenar con un amigo.",
      progress: 0,
      target: 1,
      completed: false,
      xp: 30,
    });
  });

  it("completes with one duo and gives its achievement", () => {
    const missions = computeWeeklyMissions({ ...base, hasSessionThisWeek: true, duoSessionsThisWeek: 2 });
    expect(missions.find((m) => m.id === "train_together")).toMatchObject({ progress: 1, completed: true });
    expect(missionAchievements("2026-W50", missions, "2026-12-09").map((a) => a.code)).toEqual(["mission:2026-W50:train_together"]);
  });

  it("leaves existing calls without the new fields unchanged", () => {
    expect(computeWeeklyMissions(base).map((m) => m.id)).toEqual(["train_days", "set_pr", "cardio_sessions"]);
  });
});
