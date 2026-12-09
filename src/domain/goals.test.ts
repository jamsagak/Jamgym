import { describe, expect, it } from "vitest";
import { describeGoalCombination, goalsOf, normalizeGoals, resolvePrimaryGoal, secondaryGoals } from "./goals";

describe("resolvePrimaryGoal", () => {
  it("a single goal is its own primary goal", () => {
    for (const goal of ["hypertrophy", "strength", "fat_loss", "recomposition", "general"] as const) {
      expect(resolvePrimaryGoal([goal])).toBe(goal);
    }
  });

  it("fat loss + muscle gain → recomposition", () => {
    expect(resolvePrimaryGoal(["fat_loss", "hypertrophy"])).toBe("recomposition");
    expect(resolvePrimaryGoal(["fat_loss", "recomposition"])).toBe("recomposition");
    expect(resolvePrimaryGoal(["hypertrophy", "strength", "fat_loss"])).toBe("recomposition");
  });

  it("fat loss alone or with general / strength → fat loss", () => {
    expect(resolvePrimaryGoal(["fat_loss", "general"])).toBe("fat_loss");
    expect(resolvePrimaryGoal(["strength", "fat_loss"])).toBe("fat_loss");
    expect(resolvePrimaryGoal(["strength", "fat_loss", "general"])).toBe("fat_loss");
  });

  it("hypertrophy + strength → hypertrophy", () => {
    expect(resolvePrimaryGoal(["strength", "hypertrophy"])).toBe("hypertrophy");
  });

  it("recomposition anywhere wins", () => {
    expect(resolvePrimaryGoal(["strength", "recomposition"])).toBe("recomposition");
    expect(resolvePrimaryGoal(["general", "recomposition", "hypertrophy"])).toBe("recomposition");
  });

  it("general only wins alone (or with nothing)", () => {
    expect(resolvePrimaryGoal(["general", "strength"])).toBe("strength");
    expect(resolvePrimaryGoal(["general", "hypertrophy"])).toBe("hypertrophy");
    expect(resolvePrimaryGoal([])).toBe("general");
    expect(resolvePrimaryGoal(null)).toBe("general");
  });
});

describe("normalizeGoals / secondaryGoals / goalsOf", () => {
  it("dedupes, drops unknown values and uses the canonical order", () => {
    expect(normalizeGoals(["general", "fat_loss", "strength", "fat_loss", "nope", null])).toEqual(["strength", "fat_loss", "general"]);
    expect(normalizeGoals(undefined)).toEqual([]);
  });

  it("secondary goals exclude the primary goal and general", () => {
    expect(secondaryGoals(["hypertrophy", "strength", "general"])).toEqual(["strength"]);
    expect(secondaryGoals(["fat_loss", "hypertrophy"])).toEqual(["hypertrophy", "fat_loss"]);
    expect(secondaryGoals(["general"])).toEqual([]);
    expect(secondaryGoals(["strength"], "strength")).toEqual([]);
  });

  it("profiles without a goal list fall back to the single goal", () => {
    expect(goalsOf({ goal: "strength", goals: null })).toEqual(["strength"]);
    expect(goalsOf({ goal: "strength", goals: [] })).toEqual(["strength"]);
    expect(goalsOf({ goal: "hypertrophy", goals: ["strength", "hypertrophy"] })).toEqual(["hypertrophy", "strength"]);
  });
});

describe("describeGoalCombination", () => {
  it("is null for a single goal", () => {
    expect(describeGoalCombination(["strength"])).toBeNull();
    expect(describeGoalCombination([])).toBeNull();
  });

  it("explains recomposition", () => {
    expect(describeGoalCombination(["fat_loss", "hypertrophy"])).toBe(
      "Tu plan se centrará en recomposición corporal (perder grasa y ganar músculo a la vez)",
    );
    expect(describeGoalCombination(["fat_loss", "hypertrophy", "strength"])).toBe(
      "Tu plan se centrará en recomposición corporal (perder grasa y ganar músculo a la vez) · también trabajaremos la fuerza",
    );
  });

  it("names the priority and the rest", () => {
    expect(describeGoalCombination(["strength", "hypertrophy"])).toBe("Prioridad: ganar músculo · también trabajaremos la fuerza");
    expect(describeGoalCombination(["fat_loss", "strength", "general"])).toBe(
      "Prioridad: perder grasa · también trabajaremos la fuerza y tu forma física general",
    );
  });
});
