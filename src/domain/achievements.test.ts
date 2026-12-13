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
    trainingDays: 2,
    trainingDaysThisWeek: 1,
    weekKey: "2026-W49",
    skillXpBefore: emptySkillXp(),
    skillXpAfter: emptySkillXp(),
    ...overrides,
  };
}

const codes = (i: AchievementInput) => detectAchievements(i).map((a) => a.code);

describe("detectAchievements", () => {
  it("first workout and milestones", () => {
    expect(codes(input({ trainingDays: 1 }))).toEqual(["workouts:1"]);
    expect(codes(input({ trainingDays: 10 }))).toEqual(["workouts:1", "workouts:10"]);
    const first = detectAchievements(input({ trainingDays: 1 }))[0];
    expect(first?.title).toBe("Primer entrenamiento");
  });

  it("the first log of an exercise is a baseline, never a record (GAM-5)", () => {
    const result = detectAchievements(input({ strength: [{ exercise: bench, sets: [{ weightKg: 15, reps: 10 }] }] }));
    expect(result.some((a) => a.code.startsWith("pr_"))).toBe(false);
  });

  it("weight PR title and code once there is a previous mark", () => {
    const prev = { bench: { maxWeightKg: 12.5, maxE1rm: null, maxDurationMin: null, maxSpeedKmh: null } };
    const result = detectAchievements(input({ previousBests: prev, strength: [{ exercise: bench, sets: [{ weightKg: 15, reps: 10 }] }] }));
    const pr = result.find((a) => a.code.startsWith("pr_weight"));
    expect(pr).toMatchObject({ code: "pr_weight:bench:15", title: "Nuevo récord: 15 kg en Press de banca", exerciseId: "bench" });
    // no e1RM record without a previous e1RM
    expect(result.some((a) => a.code.startsWith("pr_e1rm"))).toBe(false);
  });

  it("record weights are floored to the exercise increment (GAM-1)", () => {
    const barbell = { ...bench, incrementKg: 2.5 };
    const prev = { bench: { maxWeightKg: 100, maxE1rm: 116.7, maxDurationMin: null, maxSpeedKmh: null } };
    // 100,01 kg is 100 kg: no record, and the e1RM uses the floored weight too.
    expect(codes(input({ previousBests: prev, strength: [{ exercise: barbell, sets: [{ weightKg: 100.01, reps: 5 }] }] }))).toEqual([
      "workouts:1",
    ]);
    // 102,4 kg floors to 100 kg; 103 kg floors to 102,5 kg (the record shown).
    expect(codes(input({ previousBests: prev, strength: [{ exercise: barbell, sets: [{ weightKg: 102.4, reps: 1 }] }] }))).toEqual([
      "workouts:1",
    ]);
    const result = detectAchievements(input({ previousBests: prev, strength: [{ exercise: barbell, sets: [{ weightKg: 103, reps: 1 }] }] }));
    expect(result.find((a) => a.code.startsWith("pr_weight"))).toMatchObject({
      code: "pr_weight:bench:102.5",
      title: "Nuevo récord: 102,5 kg en Press de banca",
    });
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

  it("cardio records need a previous mark (the first log is the baseline)", () => {
    const first = codes(input({ cardio: [{ exercise: treadmill, durationMin: 20, speedKmh: 5 }] }));
    expect(first.some((c) => c.startsWith("pr_cardio"))).toBe(false);

    const longer = codes(
      input({
        previousBests: { walk: { maxWeightKg: null, maxE1rm: null, maxDurationMin: 15, maxSpeedKmh: 5 } },
        cardio: [{ exercise: treadmill, durationMin: 20, speedKmh: 5 }],
      }),
    );
    expect(longer).toContain("pr_cardio_duration:walk:20");

    const prev = { walk: { maxWeightKg: null, maxE1rm: null, maxDurationMin: 25, maxSpeedKmh: 4.5 } };
    const later = codes(input({ previousBests: prev, cardio: [{ exercise: treadmill, durationMin: 20, speedKmh: 5 }] }));
    expect(later).toContain("pr_cardio_speed:walk:5");
    expect(later.some((c) => c.startsWith("pr_cardio_duration"))).toBe(false);
  });

  it("cardio records ignore micro increments and logs under the minimum duration", () => {
    const prev = { walk: { maxWeightKg: null, maxE1rm: null, maxDurationMin: 30, maxSpeedKmh: 6 } };
    // 30,9 min is 30 whole minutes; 6,4 km/h floors to 6 km/h.
    expect(codes(input({ previousBests: prev, cardio: [{ exercise: treadmill, durationMin: 30.9, speedKmh: 6.4 }] }))).toEqual([
      "workouts:1",
    ]);
    // A 2-minute log never sets a speed record, however fast.
    expect(codes(input({ previousBests: prev, cardio: [{ exercise: treadmill, durationMin: 2, speedKmh: 20 }] }))).toEqual([
      "workouts:1",
    ]);
    expect(codes(input({ previousBests: prev, cardio: [{ exercise: treadmill, durationMin: 31, speedKmh: 6.5 }] }))).toEqual([
      "workouts:1",
      "pr_cardio_duration:walk:31",
      "pr_cardio_speed:walk:6.5",
    ]);
  });

  it("skill level-ups: one per skill per log, for the highest level reached (GAM-1)", () => {
    const after = { ...emptySkillXp(), chest: 210 };
    const before = { ...emptySkillXp(), chest: 40 };
    expect(codes(input({ skillXpBefore: before, skillXpAfter: after }))).toEqual(["workouts:1", "skill_level:chest:2"]);
    // 30.000 XP in one log (level 24) is one achievement, not 24.
    const burst = detectAchievements(input({ skillXpAfter: { ...emptySkillXp(), legs: 30_000 } })).filter((a) =>
      a.code.startsWith("skill_level"),
    );
    expect(burst).toEqual([expect.objectContaining({ code: "skill_level:legs:24", xp: 240 })]);
  });

  it("3 training days (not log entries) in the same ISO week", () => {
    expect(codes(input({ trainingDaysThisWeek: 3 }))).toContain("week_3:2026-W49");
    expect(codes(input({ trainingDaysThisWeek: 2 }))).not.toContain("week_3:2026-W49");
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
    const granted = missionAchievements("2026-W49", computeWeeklyMissions(base), "2026-12-03");
    expect(granted.map((a) => a.code)).toEqual(["mission:2026-W49:cardio_sessions"]);
  });

  it("'Completa la rutina de hoy' is daily: it pays once per day, not once per week (GAM-3)", () => {
    const done = computeWeeklyMissions({ ...base, todayRoutineExerciseIds: ["a"], todayLoggedExerciseIds: ["a"] });
    expect(done[3]).toMatchObject({ id: "routine_today", completed: true, daily: true });
    const monday = missionAchievements("2026-W49", done, "2026-11-30").map((a) => a.code);
    const wednesday = missionAchievements("2026-W49", done, "2026-12-02").map((a) => a.code);
    expect(monday).toContain("mission:2026-11-30:routine_today");
    expect(wednesday).toContain("mission:2026-12-02:routine_today");
    // The weekly missions keep one code for the whole week.
    expect(monday).toContain("mission:2026-W49:cardio_sessions");
    expect(wednesday).toContain("mission:2026-W49:cardio_sessions");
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
