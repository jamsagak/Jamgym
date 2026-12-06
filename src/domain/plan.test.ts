import { describe, expect, it } from "vitest";
import {
  healthyBmiBand,
  healthyBodyFatBand,
  macroTargets,
  MINOR_WEIGHT_NOTE,
  recommendWeight,
  restBetweenSets,
  waterGlasses,
  weightGoalTimeline,
  type WeightRecommendationInput,
} from "./plan";

describe("macros", () => {
  it("fat ~0.8 g/kg, carbs are the remainder", () => {
    const m = macroTargets({ calories: 2500, proteinG: 160, weightKg: 80 });
    // 0.8 × 80 = 64 g < 20 % of 2500 kcal (55.6 g) → 64 → rounded to 65 g.
    expect(m).toMatchObject({ proteinG: 160, fatG: 65 });
    // (2500 − 160×4 − 65×9) / 4 = 318.75 → 320 g.
    expect(m.carbsG).toBe(320);
    expect(m.pct.protein + m.pct.fat + m.pct.carbs).toBeGreaterThanOrEqual(99);
  });

  it("fat is at least 20 % of the calories for light athletes", () => {
    const m = macroTargets({ calories: 3000, proteinG: 100, weightKg: 50 });
    // 0.8 × 50 = 40 g, but 20 % of 3000 kcal = 66.7 g → rounded up to 70 g.
    expect(m.fatG).toBe(70);
    expect(m.fatG * 9).toBeGreaterThanOrEqual(3000 * 0.2);
  });

  it("carbs never go negative", () => {
    expect(macroTargets({ calories: 1000, proteinG: 200, weightKg: 100 }).carbsG).toBe(0);
  });
});

describe("water and rest", () => {
  it("250 ml glasses, rounded up", () => {
    expect(waterGlasses(2.8)).toBe(12);
    expect(waterGlasses(2.5)).toBe(10);
    expect(waterGlasses(2.6)).toBe(11);
  });

  it("rest by goal", () => {
    expect(restBetweenSets("strength")).toMatchObject({ min: 120, max: 180 });
    expect(restBetweenSets("hypertrophy")).toMatchObject({ min: 90, max: 120 });
    for (const goal of ["fat_loss", "general", "recomposition"] as const) {
      expect(restBetweenSets(goal)).toMatchObject({ min: 60, max: 90 });
    }
  });
});

describe("weight-goal timeline", () => {
  it("loss at 0.5–1 % per week of the mid-point weight, with dates", () => {
    const t = weightGoalTimeline({ currentKg: 90, targetKg: 80, heightCm: 180, startDate: "2026-01-05" });
    // mid 85 kg → 0.85–0.425 kg/week → 10 kg in 12–24 weeks.
    expect(t).toMatchObject({ kind: "loss", deltaKg: -10, weeks: { min: 12, max: 24 }, warning: null });
    expect(t.weeklyKg).toEqual({ min: 0.45, max: 0.85 });
    expect(t.dates).toEqual({ from: "2026-03-30", to: "2026-06-22" });
  });

  it("gain at 0.25–0.5 % per week", () => {
    const t = weightGoalTimeline({ currentKg: 70, targetKg: 74, heightCm: 178, startDate: null });
    // mid 72 kg → 0.36–0.18 kg/week → 4 kg in 12–23 weeks.
    expect(t).toMatchObject({ kind: "gain", deltaKg: 4, weeks: { min: 12, max: 23 }, dates: null });
  });

  it("target equal to the current weight is maintenance (flat line, no dates)", () => {
    expect(weightGoalTimeline({ currentKg: 75, targetKg: 75.2, heightCm: 175, startDate: "2026-01-01" })).toMatchObject({
      kind: "maintain",
      weeks: null,
      dates: null,
    });
  });

  it("a target under BMI 18.5 gets a warning instead of a date", () => {
    const t = weightGoalTimeline({ currentKg: 60, targetKg: 50, heightCm: 175, startDate: "2026-01-01" });
    expect(t.kind).toBe("unrealistic");
    expect(t.weeks).toBeNull();
    expect(t.dates).toBeNull();
    expect(t.warning).toMatch(/18,5/);
    expect(t.warning).toMatch(/57 kg/);
  });
});

describe("recommended weight", () => {
  const male34: WeightRecommendationInput = { heightCm: 180, weightKg: 94, age: 34, sex: "male", bodyFatPct: null, goal: "fat_loss" };

  it("bands by age and sex", () => {
    expect(healthyBmiBand(null)).toEqual({ min: 18.5, max: 24.9 });
    expect(healthyBmiBand(64)).toEqual({ min: 18.5, max: 24.9 });
    expect(healthyBmiBand(65)).toEqual({ min: 22, max: 27 });
    expect(healthyBodyFatBand("male", 39)).toEqual({ min: 15, max: 20 });
    expect(healthyBodyFatBand("male", 40)).toEqual({ min: 17, max: 22 });
    expect(healthyBodyFatBand("male", 59)).toEqual({ min: 17, max: 22 });
    expect(healthyBodyFatBand("male", 60)).toEqual({ min: 19, max: 24 });
    expect(healthyBodyFatBand("female", 39)).toEqual({ min: 22, max: 28 });
    expect(healthyBodyFatBand("female", 40)).toEqual({ min: 24, max: 30 });
    expect(healthyBodyFatBand("female", 60)).toEqual({ min: 26, max: 32 });
    // Unknown age → under-40 band.
    expect(healthyBodyFatBand("female", null)).toEqual({ min: 22, max: 28 });
  });

  it("overweight without body fat: healthy range, lose 5–10 %, suggested mid-point", () => {
    const r = recommendWeight(male34);
    // 180 cm → 18.5 × 3.24 = 59.9 → 60; 24.9 × 3.24 = 80.7 → 81.
    expect(r.healthy).toMatchObject({ min: 60, max: 81, note: null });
    expect(r.healthy?.label).toBe("Rango saludable para 180 cm (IMC 18,5–24,9)");
    expect(r.bodyFat).toBeNull();
    // 94 × 0.90 = 84.6 → 85; 94 × 0.95 = 89.3 → 89.
    expect(r.milestone).toMatchObject({ kind: "lose", min: 85, max: 89, label: "Primera meta: bajar un 5–10 %" });
    expect(r.suggestedTargetKg).toBe(87);
    expect(r.disclaimer).toMatch(/composición corporal/);
  });

  it("body fat above the band: lean mass at 15–20 % (male under 40)", () => {
    const r = recommendWeight({ ...male34, bodyFatPct: 28 });
    // lean 94 × 0.72 = 67.7 kg → /0.85 = 79.6 → 80; /0.80 = 84.6 → 85.
    expect(r.bodyFat).toMatchObject({ min: 80, max: 85, leanMassKg: 67.7, status: "above", targetBodyFatPct: { min: 15, max: 20 } });
    expect(r.bodyFat?.label).toBe("Con tu músculo actual y 15–20 % de grasa");
    expect(r.bodyFat?.note).toMatch(/músculo/);
    expect(r.milestone?.kind).toBe("lose");
  });

  it("body fat within the band says it is already healthy (female under 40)", () => {
    const r = recommendWeight({ heightCm: 165, weightKg: 62, age: 30, sex: "female", bodyFatPct: 25, goal: "general" });
    // lean 46.5 → /0.78 = 59.6 → 60; /0.72 = 64.6 → 65.
    expect(r.bodyFat).toMatchObject({ min: 60, max: 65, status: "within" });
    expect(r.bodyFat?.note).toBe("Tu % de grasa ya está en un rango saludable.");
    expect(r.milestone).toMatchObject({ kind: "maintain", min: 60, max: 64 });
    expect(r.suggestedTargetKg).toBe(62);
  });

  it("uses the age bands for body fat (male 45 → 17–22 %, female 62 → 26–32 %)", () => {
    expect(recommendWeight({ ...male34, age: 45, bodyFatPct: 25 }).bodyFat?.targetBodyFatPct).toEqual({ min: 17, max: 22 });
    expect(
      recommendWeight({ heightCm: 160, weightKg: 70, age: 62, sex: "female", bodyFatPct: 35, goal: "general" }).bodyFat?.targetBodyFatPct,
    ).toEqual({ min: 26, max: 32 });
  });

  it("65 and over: BMI 22–27 and says so", () => {
    const r = recommendWeight({ ...male34, age: 70 });
    // 22 × 3.24 = 71.3 → 71; 27 × 3.24 = 87.5 → 87.
    expect(r.healthy).toMatchObject({ min: 71, max: 87, bmi: { min: 22, max: 27 } });
    expect(r.healthy?.label).toMatch(/22–27, a partir de 65 años/);
    expect(r.healthy?.note).toMatch(/65/);
    // BMI 29 > 27 → still a loss milestone.
    expect(r.milestone).toMatchObject({ kind: "lose", min: 85, max: 89 });
  });

  it("65 and over with BMI 26 is inside the senior band: maintain", () => {
    const r = recommendWeight({ ...male34, age: 70, weightKg: 84 });
    expect(r.milestone).toMatchObject({ kind: "maintain", min: 82, max: 86 });
  });

  it("under 18: no ranges, explains BMI-for-age percentiles", () => {
    const r = recommendWeight({ ...male34, age: 16, bodyFatPct: 20 });
    expect(r.healthy).toBeNull();
    expect(r.bodyFat).toBeNull();
    expect(r.milestone).toBeNull();
    expect(r.notes).toEqual([MINOR_WEIGHT_NOTE]);
    expect(r.suggestedTargetKg).toBe(94);
  });

  it("underweight: reach the healthy lower bound", () => {
    const r = recommendWeight({ ...male34, weightKg: 55, goal: "general" });
    expect(r.milestone).toMatchObject({ kind: "gain", min: 60, max: 60, label: "Primera meta: subir al rango saludable" });
    expect(r.suggestedTargetKg).toBe(60);
  });

  it("healthy weight: maintain ± 2 kg, clamped to the healthy range", () => {
    expect(recommendWeight({ ...male34, weightKg: 75, goal: "general" }).milestone).toMatchObject({ kind: "maintain", min: 73, max: 77 });
    // 80 kg → 78–82, capped at 81.
    expect(recommendWeight({ ...male34, weightKg: 80, goal: "general" }).milestone).toMatchObject({ min: 78, max: 81 });
    // 61 kg → 59–63, floored at 60.
    expect(recommendWeight({ ...male34, weightKg: 61, goal: "general" }).milestone).toMatchObject({ min: 60, max: 63 });
    expect(recommendWeight({ ...male34, weightKg: 75, goal: "general" }).suggestedTargetKg).toBe(75);
  });

  it("the loss milestone never goes below the healthy lower bound", () => {
    for (const age of [30, 70]) {
      for (let kg = 60; kg <= 160; kg += 0.5) {
        const r = recommendWeight({ heightCm: 160, weightKg: kg, age, sex: "female", bodyFatPct: null, goal: "fat_loss" });
        if (r.milestone?.kind === "lose") expect(r.milestone.min).toBeGreaterThanOrEqual(r.healthy!.min);
      }
    }
  });

  it("hypertrophy at a healthy weight: modest 2–5 % gain, suggested at the low end", () => {
    const r = recommendWeight({ ...male34, weightKg: 72, goal: "hypertrophy" });
    // 72 × 1.02 = 73.4 → 73; 72 × 1.05 = 75.6 → 76.
    expect(r.milestone).toMatchObject({ kind: "build", min: 73, max: 76, label: "Primera meta: ganar un 2–5 % de músculo" });
    expect(r.suggestedTargetKg).toBe(73);
  });

  it("hypertrophy gain is capped at the healthy upper bound", () => {
    // 79 × 1.05 = 83 → capped at 81; 79 × 1.02 = 80.6 → 81.
    expect(recommendWeight({ ...male34, weightKg: 79, goal: "hypertrophy" }).milestone).toMatchObject({ kind: "build", min: 81, max: 81 });
    // Already at the cap: no room to gain → maintain.
    expect(recommendWeight({ ...male34, weightKg: 80.5, goal: "hypertrophy" }).milestone).toMatchObject({ kind: "maintain", min: 79, max: 81 });
  });

  it("low body fat lifts the BMI cap for hypertrophy, even above BMI 25", () => {
    const r = recommendWeight({ ...male34, age: 28, weightKg: 85, bodyFatPct: 12, goal: "hypertrophy" });
    expect(r.bodyFat?.status).toBe("below");
    expect(r.bodyFat?.note).toMatch(/bajo/);
    // 85 × 1.02 = 86.7 → 87; 85 × 1.05 = 89.25 → 89 (no 81 kg cap).
    expect(r.milestone).toMatchObject({ kind: "build", min: 87, max: 89 });
    expect(r.milestone?.label).toMatch(/margen/);
    expect(r.suggestedTargetKg).toBe(87);
  });

  it("healthy body fat with an overweight BMI (muscle): maintain instead of lose", () => {
    const r = recommendWeight({ ...male34, age: 28, weightKg: 85, bodyFatPct: 18, goal: "strength" });
    expect(r.milestone).toMatchObject({ kind: "maintain", min: 83, max: 87, label: "Mantener tu peso: tu % de grasa es saludable" });
    expect(r.suggestedTargetKg).toBe(85);
    // Hypertrophy with healthy (not low) body fat keeps the BMI cap → no room → maintain.
    expect(recommendWeight({ ...male34, age: 28, weightKg: 85, bodyFatPct: 18, goal: "hypertrophy" }).milestone?.kind).toBe("maintain");
  });

  it("missing inputs return what can be computed", () => {
    const noHeight = recommendWeight({ ...male34, heightCm: null, bodyFatPct: 28 });
    expect(noHeight.healthy).toBeNull();
    expect(noHeight.milestone).toBeNull();
    expect(noHeight.bodyFat).toMatchObject({ min: 80, max: 85 });
    expect(noHeight.suggestedTargetKg).toBe(94);
    expect(noHeight.notes.join(" ")).toMatch(/estatura/);

    const noWeight = recommendWeight({ ...male34, weightKg: null });
    expect(noWeight.healthy).toMatchObject({ min: 60, max: 81 });
    expect(noWeight.milestone).toBeNull();
    expect(noWeight.suggestedTargetKg).toBeNull();

    // Body fat needs the sex to pick a band; unknown age uses the adult BMI band.
    const noSex = recommendWeight({ ...male34, sex: null, age: null, bodyFatPct: 28 });
    expect(noSex.bodyFat).toBeNull();
    expect(noSex.healthy).toMatchObject({ min: 60, max: 81 });
    expect(noSex.milestone?.kind).toBe("lose");
  });
});
