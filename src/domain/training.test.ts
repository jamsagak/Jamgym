import { describe, expect, it } from "vitest";
import {
  buildWarmUp,
  cardioMinutesThatFit,
  estimateSessionMinutes,
  MIN_CARDIO_BLOCK_MIN,
  isCompoundExercise,
  rampUpSets,
  dayRestSeconds,
  restSeconds,
  type WarmUpExercise,
} from "./training";

const ex = (
  name: string,
  muscleGroup: WarmUpExercise["muscleGroup"],
  equipment: string,
  weightKg: number | null = null,
  extra: Partial<WarmUpExercise> = {},
): WarmUpExercise => ({
  exerciseId: name,
  name,
  type: muscleGroup === "cardio" ? "cardio" : "strength",
  muscleGroup,
  equipment,
  weightKg,
  incrementKg: 2.5,
  ...extra,
});

describe("isCompoundExercise", () => {
  it("detects multi-joint lifts and leaves single-joint work out", () => {
    expect(isCompoundExercise(ex("Sentadilla", "legs", "Barra"))).toBe(true);
    expect(isCompoundExercise(ex("Press de banca", "chest", "Barra"))).toBe(true);
    expect(isCompoundExercise(ex("Dominadas", "back", "Peso corporal"))).toBe(true);
    expect(isCompoundExercise(ex("Extensión de cuádriceps", "legs", "Máquina"))).toBe(false);
    expect(isCompoundExercise(ex("Aperturas en polea", "chest", "Polea"))).toBe(false);
    expect(isCompoundExercise(ex("Elevaciones laterales", "shoulders", "Mancuernas"))).toBe(false);
    expect(isCompoundExercise(ex("Curl con barra", "biceps", "Barra"))).toBe(false);
    expect(isCompoundExercise(ex("Aductores en máquina", "legs", "Máquina"))).toBe(false);
    expect(isCompoundExercise(ex("Abductores en máquina", "glutes", "Máquina"))).toBe(false);
    expect(isCompoundExercise(ex("Contractora", "chest", "Máquina"))).toBe(false);
    expect(isCompoundExercise(ex("Máquina abductora", "glutes", "Máquina"))).toBe(false);
    expect(isCompoundExercise(ex("Caminata en cinta", "cardio", "Cinta"))).toBe(false);
  });
});

describe("restSeconds", () => {
  it("follows the goal's guideline range: compound lifts at the top, isolation at the bottom", () => {
    expect(restSeconds("strength", true)).toBe(180);
    expect(restSeconds("strength", false)).toBe(120);
    expect(restSeconds("hypertrophy", true)).toBe(120);
    expect(restSeconds("hypertrophy", false)).toBe(90);
    expect(restSeconds("fat_loss", true)).toBe(90);
    expect(restSeconds("general", false)).toBe(60);
    expect(restSeconds("recomposition", false)).toBe(60);
  });
});

describe("dayRestSeconds", () => {
  const day = [{ compound: false }, { compound: true }, { compound: true }, { compound: false }];
  it("uses the primary goal's rest for every exercise", () => {
    expect(dayRestSeconds("hypertrophy", [], day)).toEqual([90, 120, 120, 90]);
  });
  it("strength as a secondary goal: the first compound lift rests like strength work", () => {
    expect(dayRestSeconds("hypertrophy", ["strength"], day)).toEqual([90, 180, 120, 90]);
    expect(dayRestSeconds("fat_loss", ["strength"], day)).toEqual([60, 180, 90, 60]);
    expect(dayRestSeconds("strength", [], day)).toEqual([120, 180, 180, 120]);
    expect(dayRestSeconds("general", ["strength"], [{ compound: false }])).toEqual([60]);
  });
});

describe("rampUpSets", () => {
  it("builds ≈50 % × 8, 70 % × 5, 85 % × 2 rounded to the increment", () => {
    expect(rampUpSets(60, 2.5)).toEqual([
      { pct: 0.5, weightKg: 30, reps: 8 },
      { pct: 0.7, weightKg: 42.5, reps: 5 },
      { pct: 0.85, weightKg: 50, reps: 2 },
    ]);
    expect(rampUpSets(100, 5)).toEqual([
      { pct: 0.5, weightKg: 50, reps: 8 },
      { pct: 0.7, weightKg: 70, reps: 5 },
      { pct: 0.85, weightKg: 85, reps: 2 },
    ]);
  });

  it("drops sets that round to zero, to the working weight or to a duplicate", () => {
    // 10 kg: 5, 7.5, 8.5→7.5 (duplicate) → two sets.
    expect(rampUpSets(10, 2.5).map((s) => s.weightKg)).toEqual([5, 7.5]);
    // 2.5 kg: 1.25→2.5 (= working), 1.75→2.5, 2.125→2.5 → nothing.
    expect(rampUpSets(2.5, 2.5)).toEqual([]);
    expect(rampUpSets(0, 2.5)).toEqual([]);
  });

  it("falls back to 2.5 kg steps when the exercise has no increment", () => {
    expect(rampUpSets(40, 0).map((s) => s.weightKg)).toEqual([20, 27.5, 35]);
  });
});

describe("buildWarmUp", () => {
  it("leg day: leg drills and ramp-up sets for the first compound lift", () => {
    const warm = buildWarmUp(
      [
        ex("Sentadilla", "legs", "Barra", 60),
        ex("Prensa", "legs", "Máquina", 100),
        ex("Curl femoral", "legs", "Máquina", 30),
        ex("Hip thrust", "glutes", "Barra", 50),
      ],
      ["full_gym"],
    );
    expect(warm.drills.map((d) => d.id)).toEqual(["leg_swings", "bw_squats", "glute_bridges", "hip_circles"]);
    expect(warm.cardio.minutes).toBe(5);
    expect(warm.rampUp).toMatchObject({ exerciseName: "Sentadilla", workingWeightKg: 60 });
    expect(warm.rampUp?.sets.map((s) => [s.weightKg, s.reps])).toEqual([
      [30, 8],
      [42.5, 5],
      [50, 2],
    ]);
    expect(warm.drills.some((d) => /brazos|escapular/i.test(d.name))).toBe(false);
  });

  it("chest and shoulders: arm circles, scapular push-ups and band pull-aparts", () => {
    const warm = buildWarmUp(
      [
        ex("Press de banca", "chest", "Barra", 40),
        ex("Press inclinado con mancuernas", "chest", "Mancuernas", 14),
        ex("Press militar", "shoulders", "Barra", 30),
        ex("Extensión de tríceps con cuerda", "triceps", "Polea", 15),
      ],
      ["full_gym"],
    );
    const ids = warm.drills.map((d) => d.id);
    expect(ids.slice(0, 2)).toEqual(["arm_circles", "scap_push_ups"]);
    expect(ids).toContain("band_pull_aparts");
    expect(ids.length).toBeLessThanOrEqual(4);
    expect(ids.some((id) => ["leg_swings", "bw_squats"].includes(id))).toBe(false);
    expect(warm.rampUp?.exerciseName).toBe("Press de banca");
  });

  it("back day: cat-cow and scapular pulls in a gym, Y-T-W at home", () => {
    const day = [ex("Remo con barra", "back", "Barra", 40), ex("Curl con barra", "biceps", "Barra", 20)];
    expect(buildWarmUp(day, ["full_gym"]).drills.map((d) => d.id).slice(0, 2)).toEqual(["cat_cow", "scap_pulls"]);
    const home = buildWarmUp(day, ["barbell", "dumbbells"]);
    expect(home.drills.map((d) => d.id)).toContain("prone_ytw");
    expect(home.cardio.detail).toMatch(/marcha|jumping/);
  });

  it("skips the ramp-up when the weight is unknown or the first compound lift is bodyweight", () => {
    expect(buildWarmUp([ex("Sentadilla", "legs", "Barra", null)], null).rampUp).toBeNull();
    expect(buildWarmUp([ex("Dominadas", "back", "Peso corporal", 0), ex("Remo con barra", "back", "Barra", 40)], null).rampUp).toBeNull();
    expect(buildWarmUp([ex("Flexiones", "chest", "Peso corporal", 0)], null).rampUp).toBeNull();
  });

  it("uses the day's cardio machine for the cardio block and always gives 2–4 drills", () => {
    const warm = buildWarmUp([ex("Bicicleta estática", "cardio", "Bicicleta")], ["machines"]);
    expect(warm.cardio.name).toBe("Bicicleta estática suave");
    expect(warm.drills.length).toBeGreaterThanOrEqual(2);
    expect(warm.rampUp).toBeNull();
    expect(buildWarmUp([ex("Curl martillo", "biceps", "Mancuernas", 10)], null).drills.length).toBeGreaterThanOrEqual(2);
  });
});

describe("estimateSessionMinutes", () => {
  it("adds sets × (40 s work + rest), cardio minutes and the warm-up", () => {
    // 3 × (40 + 120) = 480 s; 3 × (40 + 90) = 390 s; cardio 10 min = 600 s → 1470 s = 24.5 min, + 8 warm-up.
    expect(
      estimateSessionMinutes(
        [
          { type: "strength", sets: 3, restSec: 120 },
          { type: "strength", sets: 3, restSec: 90 },
          { type: "cardio", durationMin: 10 },
        ],
        8,
      ),
    ).toBe(33);
    expect(estimateSessionMinutes([], 0)).toBe(0);
  });
});

describe("cardioMinutesThatFit", () => {
  it("keeps the planned cardio when it fits in the session", () => {
    expect(cardioMinutesThatFit(10, 60, 40)).toBe(10);
    expect(cardioMinutesThatFit(30, null, 50)).toBe(30);
  });

  it("trims the cardio block to the time left, never under 5 minutes", () => {
    // 30-minute session where strength and warm-up already take 27: 5 minutes, not 30 on top.
    expect(cardioMinutesThatFit(30, 30, 27)).toBe(MIN_CARDIO_BLOCK_MIN);
    expect(cardioMinutesThatFit(30, 45, 33)).toBe(12);
    expect(cardioMinutesThatFit(20, 60, 61)).toBe(5);
  });
});
