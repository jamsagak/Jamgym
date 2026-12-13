import { describe, expect, it } from "vitest";
import { epley1RM, round1 } from "./oneRepMax";
import {
  accumulateSkillXp,
  cardioXp,
  emptySkillXp,
  levelForXp,
  levelProgress,
  strengthSetXp,
  totalXp,
  xpForLevel,
} from "./xp";
import { defaultIncrementKg } from "./types";

describe("epley1RM", () => {
  it("applies w × (1 + reps/30)", () => {
    expect(epley1RM(100, 10)).toBeCloseTo(133.33, 2);
    expect(epley1RM(15, 30)).toBe(30);
  });
  it("returns 0 for bodyweight or invalid reps", () => {
    expect(epley1RM(0, 10)).toBe(0);
    expect(epley1RM(50, 0)).toBe(0);
  });
  it("round1 rounds to one decimal", () => {
    expect(round1(133.333)).toBe(133.3);
  });
});

describe("xp", () => {
  it("strength set XP", () => {
    expect(strengthSetXp(15, 10)).toBe(15);
    expect(strengthSetXp(2, 2)).toBe(1); // minimum 1
    expect(strengthSetXp(0, 12)).toBe(12); // bodyweight → reps
    expect(strengthSetXp(20, 0)).toBe(0);
  });

  it("cardio XP", () => {
    expect(cardioXp(30, 0, 4)).toBe(30);
    expect(cardioXp(20, 10, 6)).toBe(60);
    expect(cardioXp(0, 5, 5)).toBe(0);
  });

  it("time-only cardio (no speed logged) earns 1 XP per minute instead of nothing", () => {
    expect(cardioXp(25, 0, 0)).toBe(25);
    expect(cardioXp(0, 0, 0)).toBe(0);
  });

  it("time-only cardio: time × intensity from the machine and the RPE (GAM-4)", () => {
    // Moderate effort (no RPE, or RPE 5) on a bike: 1 XP per minute.
    expect(cardioXp(20, 0, 0, { cardioType: "bike" })).toBe(20);
    expect(cardioXp(20, 0, 0, { cardioType: "bike", rpe: 5 })).toBe(20);
    // Harder machines and harder efforts earn more; an easy spin earns less.
    expect(cardioXp(20, 0, 0, { cardioType: "rower" })).toBe(25);
    expect(cardioXp(10, 0, 0, { cardioType: "rope", rpe: 9 })).toBe(21); // 10 × 1.5 × 1.4
    expect(cardioXp(20, 0, 0, { cardioType: "elliptical", rpe: 1 })).toBe(12);
    // The treadmill with a speed keeps its pace formula (RPE does not change it).
    expect(cardioXp(20, 10, 6, { cardioType: "treadmill", rpe: 9 })).toBe(60);
  });

  it("cardio under 3 minutes earns nothing; at most 180 minutes count (GAM-1)", () => {
    expect(cardioXp(2.5, 0, 0, { cardioType: "bike" })).toBe(0);
    expect(cardioXp(2, 0, 8)).toBe(0);
    expect(cardioXp(3, 0, 0)).toBe(3);
    expect(cardioXp(600, 0, 0, { cardioType: "bike" })).toBe(180);
  });

  it("level curve: 50 · n²", () => {
    expect(xpForLevel(1)).toBe(50);
    expect(xpForLevel(3)).toBe(450);
    expect(levelForXp(0)).toBe(0);
    expect(levelForXp(49)).toBe(0);
    expect(levelForXp(50)).toBe(1);
    expect(levelForXp(199)).toBe(1);
    expect(levelForXp(200)).toBe(2);
    expect(levelForXp(-5)).toBe(0);
  });

  it("level progress", () => {
    expect(levelProgress(125)).toEqual({ xp: 125, level: 1, current: 75, needed: 150, ratio: 0.5 });
  });

  it("accumulates XP per skill, cardio to the cardio skill", () => {
    const skills = accumulateSkillXp(
      [
        { muscleGroup: "chest", weightKg: 15, reps: 10 },
        { muscleGroup: "chest", weightKg: 15, reps: 10 },
      ],
      [{ durationMin: 30, inclinePct: 0, speedKmh: 4 }],
    );
    expect(skills.chest).toBe(30);
    expect(skills.cardio).toBe(30);
    expect(skills.back).toBe(0);
    expect(totalXp(skills)).toBe(60);
    expect(totalXp(emptySkillXp())).toBe(0);
  });

  it("default increments: 1 kg for small muscles", () => {
    expect(defaultIncrementKg("biceps")).toBe(1);
    expect(defaultIncrementKg("legs")).toBe(2.5);
  });
});
