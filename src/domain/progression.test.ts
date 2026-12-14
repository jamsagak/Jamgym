import { describe, expect, it } from "vitest";
import { MAX_SET_WEIGHT_KG } from "./logRules";
import {
  floorToIncrement,
  maxPrescribableKg,
  recommendCardio,
  recommendStrength,
  roundToIncrement,
  cardioTargetDuration,
  type StrengthConfig,
  type StrengthSession,
} from "./progression";

const config: StrengthConfig = { repMin: 8, repMax: 12, targetSets: 3, incrementKg: 2.5 };

function session(date: string, sets: [number, number, (number | null)?][]): StrengthSession {
  return { performedOn: date, sets: sets.map(([weightKg, reps, rpe]) => ({ weightKg, reps, rpe: rpe ?? null })) };
}

describe("rounding helpers", () => {
  it("rounds to the nearest increment", () => {
    expect(roundToIncrement(41.2, 2.5)).toBe(40);
    expect(roundToIncrement(41.3, 2.5)).toBe(42.5);
    expect(roundToIncrement(7.4, 1)).toBe(7);
  });
  it("floors to the increment", () => {
    expect(floorToIncrement(44.9, 2.5)).toBe(42.5);
    expect(floorToIncrement(45, 2.5)).toBe(45);
  });
  it("returns the raw value when the increment is not positive", () => {
    expect(roundToIncrement(41.234, 0)).toBe(41.23);
    expect(floorToIncrement(41.234, 0)).toBe(41.23);
  });
});

describe("recommendStrength", () => {
  it("rule 1: no history → start", () => {
    const rec = recommendStrength(config, []);
    expect(rec).toMatchObject({ kind: "start", weightKg: null, targetReps: 12, sets: 3 });
    expect(rec.reason).toMatch(/reserva/);
  });

  it("ignores empty sessions when looking for history", () => {
    expect(recommendStrength(config, [{ performedOn: "2026-12-01", sets: [] }]).kind).toBe("start");
  });

  it("rule 2: all working sets at repMax with RPE ≤ 9 → increase", () => {
    const rec = recommendStrength(config, [session("2026-12-01", [[40, 12, 8], [40, 12, 9], [40, 12, null]])]);
    expect(rec).toMatchObject({ kind: "increase", weightKg: 42.5, targetReps: 8, sets: 3 });
  });

  it("rule 2 does not trigger when an RPE is above 9", () => {
    const rec = recommendStrength(config, [session("2026-12-01", [[40, 12], [40, 12], [40, 12, 10]])]);
    expect(rec.kind).toBe("add_reps");
  });

  it("rule 2 does not trigger with fewer working sets than target", () => {
    const rec = recommendStrength(config, [session("2026-12-01", [[40, 12], [40, 12], [35, 12]])]);
    expect(rec).toMatchObject({ kind: "add_reps", weightKg: 40, targetReps: 12 });
  });

  it("rule 2 uses the exercise increment (small muscles)", () => {
    const small = { ...config, incrementKg: 1 };
    const rec = recommendStrength(small, [session("2026-12-01", [[10, 12], [10, 12], [10, 12]])]);
    expect(rec.weightKg).toBe(11);
  });

  it("rule 3: same weight for 3 sessions without more reps → deload", () => {
    const rec = recommendStrength(config, [
      session("2026-12-05", [[50, 9], [50, 9], [50, 8]]),
      session("2026-12-03", [[50, 10], [50, 9], [50, 8]]),
      session("2026-12-01", [[50, 9], [50, 9], [50, 8]]),
    ]);
    expect(rec).toMatchObject({ kind: "deload", weightKg: 45, targetReps: 12 });
  });

  it("rule 3 rounds the deload down to the increment", () => {
    const rec = recommendStrength(config, [
      session("2026-12-05", [[47.5, 9], [47.5, 9], [47.5, 8]]),
      session("2026-12-03", [[47.5, 9], [47.5, 9], [47.5, 8]]),
      session("2026-12-01", [[47.5, 9], [47.5, 9], [47.5, 8]]),
    ]);
    // 47.5 × 0.9 = 42.75 → 42.5
    expect(rec.weightKg).toBe(42.5);
  });

  it("rule 3 does not trigger when reps increased", () => {
    const rec = recommendStrength(config, [
      session("2026-12-05", [[50, 10], [50, 10], [50, 9]]),
      session("2026-12-03", [[50, 9], [50, 9], [50, 9]]),
      session("2026-12-01", [[50, 9], [50, 9], [50, 8]]),
    ]);
    expect(rec).toMatchObject({ kind: "add_reps", weightKg: 50, targetReps: 11 });
  });

  it("rule 3 compares like with like: a shorter newest session is not a stall (TR-06)", () => {
    // Newest session cut short (2 sets) but each set beat the oldest one's: no false deload.
    const shorter = recommendStrength(config, [
      session("2026-12-05", [[50, 10], [50, 10]]),
      session("2026-12-03", [[50, 9], [50, 9], [50, 9]]),
      session("2026-12-01", [[50, 9], [50, 9], [50, 9]]),
    ]);
    expect(shorter).toMatchObject({ kind: "add_reps", weightKg: 50, targetReps: 11 });
    // Same first sets and nothing more: still a stall, whatever the set count.
    const stalled = recommendStrength(config, [
      session("2026-12-05", [[50, 9], [50, 9]]),
      session("2026-12-03", [[50, 9], [50, 9], [50, 9]]),
      session("2026-12-01", [[50, 9], [50, 9], [50, 9]]),
    ]);
    expect(stalled).toMatchObject({ kind: "deload", weightKg: 45 });
  });

  it("rule 3 does not trigger when the weight changed", () => {
    const rec = recommendStrength(config, [
      session("2026-12-05", [[50, 9], [50, 9], [50, 9]]),
      session("2026-12-03", [[50, 9], [50, 9], [50, 9]]),
      session("2026-12-01", [[47.5, 9], [47.5, 9], [47.5, 9]]),
    ]);
    expect(rec.kind).toBe("add_reps");
  });

  it("rule 4: majority of sets below repMin in the last 2 sessions → decrease", () => {
    const rec = recommendStrength(config, [
      session("2026-12-03", [[60, 6], [60, 5], [60, 8]]),
      session("2026-12-01", [[60, 7], [60, 6], [60, 6]]),
    ]);
    expect(rec).toMatchObject({ kind: "decrease", weightKg: 57.5, targetReps: 8 });
  });

  it("rule 4 needs two sessions", () => {
    const rec = recommendStrength(config, [session("2026-12-03", [[60, 6], [60, 5], [60, 5]])]);
    expect(rec).toMatchObject({ kind: "add_reps", targetReps: 7 });
  });

  it("rule 4 never goes below 0 kg", () => {
    const rec = recommendStrength(config, [
      session("2026-12-03", [[2, 3], [2, 3], [2, 3]]),
      session("2026-12-01", [[2, 3], [2, 3], [2, 3]]),
    ]);
    expect(rec.weightKg).toBe(0);
  });

  it("rule 5: otherwise add a rep, capped at repMax", () => {
    const rec = recommendStrength(config, [session("2026-12-01", [[40, 12], [40, 11], [40, 10]])]);
    expect(rec).toMatchObject({ kind: "add_reps", weightKg: 40, targetReps: 12 });
    expect(rec.reason).toContain("40 kg");
  });
});

describe("recommendCardio", () => {
  const base = { durationMin: 20, speedKmh: 5, inclinePct: 3, rpe: null as number | null };

  it("no history → beginner default", () => {
    expect(recommendCardio(null, "beginner")).toMatchObject({
      kind: "start",
      durationMin: 10,
      speedKmh: 4,
      inclinePct: 2,
    });
  });

  it("RPE ≥ 9 → reduce duration 10 %", () => {
    expect(recommendCardio({ ...base, rpe: 9 }, "beginner")).toMatchObject({
      kind: "reduce",
      durationMin: 18,
      speedKmh: 5,
      inclinePct: 3,
    });
  });

  it("reduce never goes below 5 minutes", () => {
    expect(recommendCardio({ ...base, durationMin: 5, rpe: 10 }, "beginner").durationMin).toBe(5);
  });

  it("RPE 8 → repeat", () => {
    expect(recommendCardio({ ...base, rpe: 8 }, "beginner")).toMatchObject({ kind: "repeat", durationMin: 20 });
  });

  it("easy session below target → add max(2, 10 %) minutes", () => {
    expect(recommendCardio({ ...base, rpe: 6 }, "beginner")).toMatchObject({ kind: "duration", durationMin: 22 });
    expect(recommendCardio({ ...base, durationMin: 10 }, "beginner").durationMin).toBe(12);
  });

  it("duration increase is capped at the target", () => {
    expect(recommendCardio({ ...base, durationMin: 29 }, "beginner").durationMin).toBe(30);
    expect(recommendCardio({ ...base, durationMin: 42 }, "intermediate").durationMin).toBe(45);
  });

  it("target is 30 min for beginners and 45 otherwise", () => {
    expect(cardioTargetDuration("beginner")).toBe(30);
    expect(cardioTargetDuration("advanced")).toBe(45);
  });

  it("at target duration → +0.3 km/h until the walking cap", () => {
    expect(recommendCardio({ ...base, durationMin: 30 }, "beginner")).toMatchObject({ kind: "speed", speedKmh: 5.3 });
    expect(recommendCardio({ ...base, durationMin: 30, speedKmh: 6.4 }, "beginner").speedKmh).toBe(6.5);
  });

  it("at walking cap → +1 % incline", () => {
    expect(recommendCardio({ ...base, durationMin: 45, speedKmh: 6.5 }, "advanced")).toMatchObject({
      kind: "incline",
      inclinePct: 4,
    });
  });

  it("everything capped → maintain", () => {
    expect(recommendCardio({ durationMin: 45, speedKmh: 7, inclinePct: 12, rpe: 5 }, "advanced")).toMatchObject({
      kind: "maintain",
      durationMin: 45,
      speedKmh: 7,
      inclinePct: 12,
    });
  });
});

describe("recommendStrength load ceiling", () => {
  const legPress: StrengthConfig = { repMin: 10, repMax: 15, targetSets: 3, incrementKg: 5 };

  it("never prescribes more than the log accepts", () => {
    expect(maxPrescribableKg(5)).toBe(MAX_SET_WEIGHT_KG);
    expect(maxPrescribableKg(7.5)).toBe(495);
  });

  it("holds the ceiling instead of increasing past it", () => {
    const rec = recommendStrength(legPress, [session("2026-06-03", [[500, 15], [500, 15], [500, 15], [500, 15]])]);
    expect(rec).toMatchObject({ kind: "add_reps", weightKg: 500, targetReps: 15, sets: 3 });
    expect(rec.reason).toMatch(/máximo/);
  });

  it("increases up to the ceiling when the next step would pass it", () => {
    const rec = recommendStrength(legPress, [session("2026-06-03", [[497.5, 15], [497.5, 15], [497.5, 15]])]);
    expect(rec).toMatchObject({ kind: "increase", weightKg: 500, targetReps: 10 });
  });

  it("caps a kept load whose rounding would pass the ceiling", () => {
    const odd: StrengthConfig = { ...legPress, incrementKg: 7.5 };
    const rec = recommendStrength(odd, [session("2026-06-03", [[500, 12], [500, 12], [500, 12]])]);
    expect(rec.kind).toBe("add_reps");
    expect(rec.weightKg).toBeLessThanOrEqual(MAX_SET_WEIGHT_KG);
  });
});
