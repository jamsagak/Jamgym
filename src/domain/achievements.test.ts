import { describe, expect, it } from "vitest";
import { detectAchievements, isPersonalRecordCode, type AchievementInput } from "./achievements";
import { computeWeeklyMissions, missionAchievements } from "./missions";
import { isoDayOfWeek, isoWeekKey, isoWeekRange, toDateString } from "./dates";
import { emptySkillXp } from "./xp";

const bench = { id: "bench", name: "Press de banca", muscleGroup: "chest" as const };
const treadmill = { id: "walk", name: "Caminata en cinta", muscleGroup: "cardio" as const };

function input(overrides: Partial<AchievementInput> = {}): AchievementInput {
  return {
    strength: [],
    cardio: [],
    previousBests: {},
    totalWorkouts: 2,
    workoutsThisWeek: 1,
    weekKey: "2026-W49",
    skillXpBefore: emptySkillXp(),
    skillXpAfter: emptySkillXp(),
    ...overrides,
  };
}

const codes = (i: AchievementInput) => detectAchievements(i).map((a) => a.code);

describe("detectAchievements", () => {
  it("first workout and milestones", () => {
    expect(codes(input({ totalWorkouts: 1 }))).toEqual(["workouts:1"]);
    expect(codes(input({ totalWorkouts: 10 }))).toEqual(["workouts:1", "workouts:10"]);
    const first = detectAchievements(input({ totalWorkouts: 1 }))[0];
    expect(first?.title).toBe("Primer entrenamiento");
  });

  it("weight PR on the first log of an exercise (baseline record)", () => {
    const result = detectAchievements(input({ strength: [{ exercise: bench, sets: [{ weightKg: 15, reps: 10 }] }] }));
    const pr = result.find((a) => a.code.startsWith("pr_weight"));
    expect(pr).toMatchObject({ code: "pr_weight:bench:15", title: "Nuevo récord: 15 kg en Press de banca", exerciseId: "bench" });
    // no e1RM record without a previous mark
    expect(result.some((a) => a.code.startsWith("pr_e1rm"))).toBe(false);
  });

  it("weight and e1RM PRs only when beating previous bests", () => {
    const prev = { bench: { maxWeightKg: 15, maxE1rm: 20, maxDurationMin: null, maxSpeedKmh: null } };
    expect(codes(input({ previousBests: prev, strength: [{ exercise: bench, sets: [{ weightKg: 15, reps: 10 }] }] }))).toEqual([
      "workouts:1",
    ]);
    const better = codes(
      input({
        previousBests: prev,
        strength: [
          { exercise: bench, sets: [{ weightKg: 15, reps: 12 }] },
          { exercise: bench, sets: [{ weightKg: 17.5, reps: 8 }] },
        ],
      }),
    );
    expect(better).toContain("pr_weight:bench:17.5");
    expect(better).toContain("pr_e1rm:bench:22.2");
  });

  it("bodyweight sets never produce weight records", () => {
    expect(codes(input({ strength: [{ exercise: bench, sets: [{ weightKg: 0, reps: 20 }] }] }))).toEqual(["workouts:1"]);
  });

  it("cardio duration (baseline) and speed (needs a previous mark)", () => {
    const first = codes(input({ cardio: [{ exercise: treadmill, durationMin: 20, speedKmh: 5 }] }));
    expect(first).toContain("pr_cardio_duration:walk:20");
    expect(first.some((c) => c.startsWith("pr_cardio_speed"))).toBe(false);

    const prev = { walk: { maxWeightKg: null, maxE1rm: null, maxDurationMin: 25, maxSpeedKmh: 4.5 } };
    const later = codes(input({ previousBests: prev, cardio: [{ exercise: treadmill, durationMin: 20, speedKmh: 5 }] }));
    expect(later).toContain("pr_cardio_speed:walk:5");
    expect(later.some((c) => c.startsWith("pr_cardio_duration"))).toBe(false);
  });

  it("skill level-ups, one per level crossed", () => {
    const after = { ...emptySkillXp(), chest: 210 };
    const before = { ...emptySkillXp(), chest: 40 };
    expect(codes(input({ skillXpBefore: before, skillXpAfter: after }))).toEqual([
      "workouts:1",
      "skill_level:chest:1",
      "skill_level:chest:2",
    ]);
  });

  it("3 workouts in the same ISO week", () => {
    expect(codes(input({ workoutsThisWeek: 3 }))).toContain("week_3:2026-W49");
    expect(codes(input({ workoutsThisWeek: 2 }))).not.toContain("week_3:2026-W49");
  });

  it("classifies PR codes", () => {
    expect(isPersonalRecordCode("pr_weight:x:10")).toBe(true);
    expect(isPersonalRecordCode("pr_cardio_speed:x:5")).toBe(true);
    expect(isPersonalRecordCode("workouts:1")).toBe(false);
  });
});

describe("computeWeeklyMissions", () => {
  const base = {
    daysPerWeek: 3,
    trainedDates: ["2026-11-30", "2026-12-02", "2026-12-02"],
    prsThisWeek: 0,
    cardioSessionsThisWeek: 2,
    todayRoutineExerciseIds: [],
    todayLoggedExerciseIds: [],
  };

  it("computes progress for each mission", () => {
    const missions = computeWeeklyMissions(base);
    expect(missions.map((m) => [m.id, m.progress, m.target, m.completed])).toEqual([
      ["train_days", 2, 3, false],
      ["set_pr", 0, 1, false],
      ["cardio_sessions", 2, 2, true],
    ]);
  });

  it("defaults to 3 days and caps progress at the target", () => {
    const missions = computeWeeklyMissions({ ...base, daysPerWeek: null, prsThisWeek: 4 });
    expect(missions[0]?.target).toBe(3);
    expect(missions[1]).toMatchObject({ progress: 1, completed: true });
  });

  it("adds the routine mission when today has a routine day", () => {
    const missions = computeWeeklyMissions({
      ...base,
      todayRoutineExerciseIds: ["a", "b", "b"],
      todayLoggedExerciseIds: ["a", "z"],
    });
    expect(missions[3]).toMatchObject({ id: "routine_today", progress: 1, target: 2, completed: false });
  });

  it("grants achievements for completed missions", () => {
    const granted = missionAchievements("2026-W49", computeWeeklyMissions(base));
    expect(granted.map((a) => a.code)).toEqual(["mission:2026-W49:cardio_sessions"]);
  });
});

describe("dates", () => {
  it("ISO weeks and days", () => {
    expect(isoDayOfWeek("2026-12-05")).toBe(6); // Saturday
    expect(isoDayOfWeek("2026-12-06")).toBe(7); // Sunday
    expect(isoWeekRange("2026-12-05")).toEqual({ start: "2026-11-30", end: "2026-12-06" });
    expect(isoWeekKey("2026-12-05")).toBe("2026-W49");
    expect(isoWeekKey("2027-01-01")).toBe("2026-W53");
    expect(isoWeekKey("2024-12-30")).toBe("2025-W01");
  });
  it("formats local dates", () => {
    expect(toDateString(new Date(2026, 0, 7))).toBe("2026-01-07");
  });
});
