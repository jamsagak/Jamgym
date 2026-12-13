import { describe, expect, it } from "vitest";
import {
  ageFromBirthYear,
  bmi,
  bmiCategory,
  bmiGauge,
  bmrKatchMcArdle,
  bmrMifflinStJeor,
  buildTrainingGuidelines,
  calorieTarget,
  cardioGuidance,
  exercisesPerSession,
  isDeconditioned,
  leanMassKg,
  needsConservativeStart,
  proteinTarget,
  recommendSplit,
  repRanges,
  safetyFlags,
  tdee,
  waterLiters,
  weeklySetsPerMuscle,
  type GuidelinesInput,
} from "./bodyMetrics";

describe("body metrics", () => {
  it("age, BMI and WHO categories", () => {
    expect(ageFromBirthYear(1990, 2026)).toBe(36);
    expect(bmi(80, 180)).toBe(24.7);
    expect(bmiCategory(18.4)).toBe("underweight");
    expect(bmiCategory(24.7)).toBe("normal");
    expect(bmiCategory(25)).toBe("overweight");
    expect(bmiCategory(30)).toBe("obesity_1");
    expect(bmiCategory(35.9)).toBe("obesity_2");
    expect(bmiCategory(40)).toBe("obesity_3");
  });

  it("Mifflin–St Jeor for men and women", () => {
    expect(bmrMifflinStJeor({ weightKg: 80, heightCm: 180, age: 30, sex: "male" })).toBe(1780);
    expect(bmrMifflinStJeor({ weightKg: 60, heightCm: 165, age: 25, sex: "female" })).toBe(1345);
  });

  it("Katch–McArdle from lean mass, and TDEE by activity factor", () => {
    expect(leanMassKg(80, 20)).toBe(64);
    expect(bmrKatchMcArdle(64)).toBe(1752);
    expect(tdee(1780, "sedentary")).toBe(2136);
    expect(tdee(1780, "moderate")).toBe(2759);
    expect(tdee(1780, "very_active")).toBe(3382);
  });
});

describe("BMI gauge (CDC bands)", () => {
  it("band boundaries and marker position on a 15–40 scale", () => {
    expect(bmiGauge(18.4)).toMatchObject({ band: "underweight", label: "Bajo peso" });
    expect(bmiGauge(18.5).band).toBe("normal");
    expect(bmiGauge(24.9).band).toBe("normal");
    expect(bmiGauge(25).band).toBe("overweight");
    expect(bmiGauge(29.9).band).toBe("overweight");
    expect(bmiGauge(30)).toMatchObject({ band: "obesity", label: "Obesidad" });
    expect(bmiGauge(27.5).positionPct).toBe(50);
    expect(bmiGauge(12).positionPct).toBe(0);
    expect(bmiGauge(52).positionPct).toBe(100);
  });
});

describe("nutrition", () => {
  it("fat loss is a 15–20 % deficit", () => {
    expect(calorieTarget(2759, 1780, "fat_loss")).toMatchObject({ min: 2210, max: 2350, target: 2280 });
  });

  it("fat loss never goes below BMR", () => {
    const t = calorieTarget(1900, 1780, "fat_loss");
    expect(t).toMatchObject({ min: 1780, max: 1780, target: 1780 });
    expect(t.explanation).toMatch(/basal/);
  });

  it("hypertrophy is a 5–10 % surplus, strength/general maintenance", () => {
    expect(calorieTarget(2759, 1780, "hypertrophy")).toMatchObject({ min: 2900, max: 3030, target: 2970 });
    expect(calorieTarget(2759, 1780, "strength")).toMatchObject({ min: 2620, max: 2900, target: 2760 });
  });

  it("recomposition is ≈ maintenance −10 %, never below BMR", () => {
    expect(calorieTarget(2759, 1780, "recomposition")).toMatchObject({ min: 2350, max: 2620, target: 2480 });
    expect(calorieTarget(1900, 1780, "recomposition").min).toBe(1780);
  });

  it("protein 1.6–2.2 g/kg by bodyweight", () => {
    expect(proteinTarget({ weightKg: 80, heightCm: 180, bodyFatPct: null, goal: "general" })).toMatchObject({
      min: 130,
      max: 175,
      target: 130,
      basis: "bodyweight",
    });
    expect(proteinTarget({ weightKg: 80, heightCm: 180, bodyFatPct: null, goal: "fat_loss" }).target).toBe(160);
    expect(proteinTarget({ weightKg: 80, heightCm: 180, bodyFatPct: null, goal: "recomposition" }).target).toBe(160);
  });

  it("protein uses lean mass when body fat is known", () => {
    expect(proteinTarget({ weightKg: 80, heightCm: 180, bodyFatPct: 20, goal: "fat_loss" })).toMatchObject({
      min: 130,
      max: 165,
      target: 155,
      basis: "lean_mass",
    });
  });

  it("protein uses a reference weight with BMI ≥ 30 and no body fat", () => {
    const p = proteinTarget({ weightKg: 110, heightCm: 175, bodyFatPct: null, goal: "fat_loss" });
    expect(p.basis).toBe("reference_weight");
    expect(p.target).toBe(155);
  });

  it("water ~35 ml/kg", () => {
    expect(waterLiters(80)).toBe(2.8);
  });
});

describe("split", () => {
  it("1–3 days → full body", () => {
    const s = recommendSplit(3, 60, "beginner");
    expect(s.code).toBe("full_body");
    expect(s.dayFocus).toEqual(["full_body", "full_body", "full_body"]);
    expect(recommendSplit(1, 60, "advanced").dayFocus).toEqual(["full_body"]);
  });

  it("4 days → upper/lower", () => {
    expect(recommendSplit(4, 60, "intermediate")).toMatchObject({
      code: "upper_lower",
      dayFocus: ["upper", "lower", "upper", "lower"],
    });
  });

  it("5 days → upper/lower + PPL, 6 → PPL, but beginners get upper/lower + cardio days", () => {
    const five = recommendSplit(5, 60, "intermediate");
    expect(five).toMatchObject({ code: "upper_lower_ppl", dayFocus: ["upper", "lower", "push", "pull", "legs"] });
    // Legs twice a week, as the explanation says.
    expect(five.dayFocus.filter((d) => d === "lower" || d === "legs")).toHaveLength(2);
    expect(five.explanation).toContain("2 veces");
    expect(recommendSplit(6, 60, "advanced").code).toBe("push_pull_legs");
    expect(recommendSplit(6, 60, "advanced").dayFocus).toEqual(["push", "pull", "legs", "push", "pull", "legs"]);
    const beginner = recommendSplit(5, 60, "beginner");
    expect(beginner.code).toBe("upper_lower_cardio");
    expect(beginner.dayFocus.filter((d) => d === "cardio")).toHaveLength(1);
    expect(recommendSplit(6, 60, "beginner").dayFocus.filter((d) => d === "cardio")).toHaveLength(2);
  });

  it("a 7th day is light cardio", () => {
    const s = recommendSplit(7, 60, "advanced");
    expect(s.dayFocus).toHaveLength(7);
    expect(s.dayFocus[6]).toBe("cardio");
  });

  it("exercises per session from session length; weekly sets from experience", () => {
    expect(exercisesPerSession(30)).toEqual({ min: 3, max: 4 });
    expect(exercisesPerSession(45)).toEqual({ min: 4, max: 5 });
    expect(exercisesPerSession(60)).toEqual({ min: 5, max: 6 });
    expect(exercisesPerSession(90)).toEqual({ min: 7, max: 8 });
    expect(weeklySetsPerMuscle("beginner").max).toBe(10);
    expect(weeklySetsPerMuscle("intermediate")).toEqual({ min: 12, max: 16 });
    expect(weeklySetsPerMuscle("advanced")).toEqual({ min: 16, max: 20 });
  });
});

describe("rep ranges and cardio", () => {
  it("rep ranges by goal", () => {
    expect(repRanges("strength").compound).toEqual({ min: 3, max: 6 });
    expect(repRanges("hypertrophy")).toMatchObject({ compound: { min: 6, max: 12 }, accessory: { min: 10, max: 15 } });
    expect(repRanges("recomposition")).toMatchObject({ compound: { min: 6, max: 12 }, accessory: { min: 10, max: 15 } });
    const general = repRanges("general");
    expect(general.compound.min).toBeGreaterThanOrEqual(8);
    expect(general.accessory.max).toBeLessThanOrEqual(15);
  });

  it("sedentary starts with 10–20 min walks; fat loss adds sessions", () => {
    const sedentary = cardioGuidance("sedentary", "general");
    expect(sedentary.minutesPerSession).toEqual({ min: 10, max: 20 });
    expect(sedentary.sessionsPerWeek).toEqual({ min: 2, max: 3 });
    expect(sedentary.modality).toMatch(/Caminata/);
    expect(cardioGuidance("sedentary", "fat_loss").sessionsPerWeek).toEqual({ min: 3, max: 4 });
    expect(cardioGuidance("moderate", "fat_loss").sessionsPerWeek.max).toBe(4);
    expect(cardioGuidance("very_active", "hypertrophy").sessionsPerWeek).toEqual({ min: 1, max: 2 });
    expect(cardioGuidance("moderate", "recomposition")).toEqual(cardioGuidance("moderate", "general"));
  });

  it("strength as a secondary goal puts the first compound lift at 3–6 reps", () => {
    const reps = repRanges("hypertrophy", ["strength"]);
    expect(reps).toMatchObject({ compound: { min: 6, max: 12 }, accessory: { min: 10, max: 15 }, firstCompound: { min: 3, max: 6 } });
    expect(reps.explanation).toMatch(/primer básico.*3–6/);
    expect(repRanges("fat_loss", ["strength"]).firstCompound).toEqual({ min: 3, max: 6 });
    // Primary strength already trains every compound heavy; other secondaries change nothing.
    expect(repRanges("strength", ["strength"])).toEqual(repRanges("strength"));
    expect(repRanges("recomposition", ["hypertrophy", "fat_loss"])).toEqual(repRanges("recomposition"));
  });

  it("fat loss as a secondary goal adds the fat-loss cardio", () => {
    expect(cardioGuidance("moderate", "recomposition", ["fat_loss"])).toEqual(cardioGuidance("moderate", "fat_loss"));
    expect(cardioGuidance("sedentary", "recomposition", ["hypertrophy", "fat_loss"]).sessionsPerWeek).toEqual({ min: 3, max: 4 });
    expect(cardioGuidance("moderate", "hypertrophy", ["strength"])).toEqual(cardioGuidance("moderate", "hypertrophy"));
  });
});

describe("safety", () => {
  it("flags age ≥ 50, BMI ≥ 35 and sedentary with injuries", () => {
    const codes = safetyFlags({ age: 55, bmi: 36, activity: "sedentary", injuries: "rodilla" }).map((f) => f.code);
    expect(codes).toEqual(["age_50_plus", "bmi_35_plus", "sedentary_injuries"]);
    expect(safetyFlags({ age: 30, bmi: 23, activity: "active", injuries: "hombro" }).map((f) => f.code)).toEqual(["injuries"]);
    expect(safetyFlags({ age: 30, bmi: 23, activity: "sedentary", injuries: "  " })).toEqual([]);
  });

  it("injury copy is honest: names the areas the routine avoids and always sends the member to their trainer", () => {
    const [knee] = safetyFlags({ age: 30, bmi: 23, activity: "active", injuries: "Me molesta la rodilla derecha y el hombro" });
    expect(knee!.message).toContain("Dejamos fuera de tu rutina inicial los ejercicios que más cargan la rodilla y el hombro.");
    expect(knee!.message).toContain("avísale en recepción");
    const [vague] = safetyFlags({ age: 30, bmi: 23, activity: "active", injuries: "Asma" });
    expect(vague!.message).not.toContain("Dejamos fuera");
    expect(vague!.message).toContain("Tu entrenador lo tendrá en cuenta");
  });
});

describe("buildTrainingGuidelines", () => {
  const base: GuidelinesInput = {
    birthYear: 1996,
    sex: "male",
    heightCm: 180,
    weightKg: 80,
    bodyFatPct: null,
    activityLevel: "moderate",
    goal: "hypertrophy",
    experience: "intermediate",
    daysPerWeek: 4,
    sessionMinutes: 60,
    injuries: null,
  };

  it("computes everything from a complete profile", () => {
    const g = buildTrainingGuidelines(base, 2026);
    expect(g.body).toMatchObject({ age: 30, bmi: 24.7, bmiCategory: "normal", bmrKcal: 1780, tdeeKcal: 2759 });
    expect(g.nutrition?.calories.target).toBe(2970);
    expect(g.split.code).toBe("upper_lower");
    expect(g.safety.conservativeStart).toBe(false);
    expect(g.missing).toEqual([]);
    expect(g.body.bmiGauge?.band).toBe("normal");
    expect(g.nutrition).toMatchObject({ waterL: 2.8, waterGlasses: 12 });
    expect(g.nutrition?.macros.proteinG).toBe(g.nutrition?.proteinG.target);
    expect(g.rest).toMatchObject({ min: 90, max: 120 });
    expect(g.weightGoal).toBeNull();
  });

  it("adds the weight-goal timeline when a target weight is set", () => {
    const g = buildTrainingGuidelines({ ...base, targetWeightKg: 84, startDate: "2026-01-05" }, 2026);
    expect(g.weightGoal).toMatchObject({ kind: "gain", deltaKg: 4 });
    expect(g.weightGoal?.dates?.from).toMatch(/^2026-/);
  });

  it("includes the recommended weight (age from the birth year, goal and body fat)", () => {
    const g = buildTrainingGuidelines({ ...base, weightKg: 94, goal: "fat_loss", bodyFatPct: 28 }, 2026);
    expect(g.weightRecommendation.healthy).toMatchObject({ min: 60, max: 81 });
    expect(g.weightRecommendation.bodyFat).toMatchObject({ min: 80, max: 85 });
    expect(g.weightRecommendation.suggestedTargetKg).toBe(87);
  });

  it("prefers Katch–McArdle when body fat is known", () => {
    const g = buildTrainingGuidelines({ ...base, bodyFatPct: 20 }, 2026);
    expect(g.body).toMatchObject({ leanMassKg: 64, bmrMifflin: 1780, bmrKatchMcArdle: 1752, bmrKcal: 1752 });
    expect(g.nutrition?.proteinG.basis).toBe("lean_mass");
  });

  it("several goals: numbers follow the primary goal, secondary goals tune reps and cardio", () => {
    const single = buildTrainingGuidelines({ ...base, goal: "recomposition" }, 2026);
    const multi = buildTrainingGuidelines({ ...base, goal: "recomposition", goals: ["hypertrophy", "strength", "fat_loss"] }, 2026);
    expect(multi.goals).toEqual({ primary: "recomposition", secondary: ["hypertrophy", "strength", "fat_loss"] });
    expect(multi.nutrition).toEqual(single.nutrition);
    expect(multi.rest).toEqual(single.rest);
    expect(multi.weightRecommendation).toEqual(single.weightRecommendation);
    expect(multi.reps.firstCompound).toEqual({ min: 3, max: 6 });
    expect(multi.cardio).toEqual(cardioGuidance("moderate", "fat_loss"));
    // General adds nothing; without a list the single goal is used.
    expect(buildTrainingGuidelines({ ...base, goals: ["hypertrophy", "general"] }, 2026)).toEqual(buildTrainingGuidelines(base, 2026));
    expect(buildTrainingGuidelines(base, 2026).goals).toEqual({ primary: "hypertrophy", secondary: [] });
  });

  it("missing data: no nutrition, sedentary assumption, conservative start", () => {
    const g = buildTrainingGuidelines(
      { ...base, birthYear: null, sex: null, heightCm: null, activityLevel: null, sessionMinutes: null, experience: "beginner" },
      2026,
    );
    expect(g.nutrition).toBeNull();
    expect(g.missing).toEqual(["birthYear", "sex", "heightCm", "activityLevel", "sessionMinutes"]);
    expect(g.cardio.minutesPerSession).toEqual({ min: 10, max: 20 });
    expect(g.safety).toMatchObject({ conservativeStart: true, startRpe: { min: 6, max: 7 } });
    expect(g.split.exercisesPerSession).toEqual({ min: 5, max: 6 });
  });
});

describe("minors (14–17)", () => {
  const teen: GuidelinesInput = {
    birthYear: 2010,
    sex: "female",
    heightCm: 160,
    weightKg: 70,
    bodyFatPct: null,
    activityLevel: "light",
    goal: "fat_loss",
    experience: "beginner",
    daysPerWeek: 3,
    sessionMinutes: 45,
    injuries: null,
    targetWeightKg: 60,
    startDate: "2026-12-14",
  };

  it("get maintenance calories only, whatever the goal", () => {
    const g = buildTrainingGuidelines(teen, 2026);
    expect(g.body).toMatchObject({ age: 16, minor: true });
    const tdeeKcal = g.body.tdeeKcal!;
    expect(g.nutrition!.calories.target).toBe(Math.round(tdeeKcal / 10) * 10);
    expect(g.nutrition!.calories.min).toBeGreaterThanOrEqual(Math.round((tdeeKcal * 0.95) / 10) * 10);
    for (const goal of ["hypertrophy", "recomposition", "strength"] as const) {
      expect(buildTrainingGuidelines({ ...teen, goal }, 2026).nutrition!.calories.target).toBe(g.nutrition!.calories.target);
    }
    expect(calorieTarget(2000, 1400, "fat_loss", { minor: true })).toMatchObject({ target: 2000, min: 1900, max: 2100 });
  });

  it("flag the adult BMI bands as not applicable and skip the weight-loss timeline", () => {
    const g = buildTrainingGuidelines(teen, 2026);
    expect(g.body.bmi).toBe(27.3);
    expect(g.body).toMatchObject({ bmiCategory: null, bmiLabel: null, bmiGauge: null });
    expect(g.weightGoal).toBeNull();
    expect(g.weightRecommendation.healthy).toBeNull();
  });

  it("get a youth note and the conservative start", () => {
    const g = buildTrainingGuidelines({ ...teen, experience: "intermediate", activityLevel: "active" }, 2026);
    expect(g.safety.flags[0]!.code).toBe("minor");
    expect(g.safety.flags[0]!.message).toMatch(/menos de 18 años/);
    expect(g.safety.conservativeStart).toBe(true);
  });

  it("adults from 18 keep the usual deficit and BMI bands", () => {
    const g = buildTrainingGuidelines({ ...teen, birthYear: 2008 }, 2026);
    expect(g.body).toMatchObject({ age: 18, minor: false, bmiCategory: "overweight" });
    expect(g.nutrition!.calories.target).toBeLessThan(g.body.tdeeKcal!);
    expect(g.weightGoal).not.toBeNull();
    expect(g.safety.flags.map((f) => f.code)).not.toContain("minor");
  });
});

describe("deconditioned start", () => {
  it("over 65, BMI over 35, or a beginner who barely moves", () => {
    const fit = { age: 40, bmi: 24, activity: "moderate" as const, experience: "beginner" as const };
    expect(isDeconditioned(fit)).toBe(false);
    expect(isDeconditioned({ ...fit, age: 66 })).toBe(true);
    expect(isDeconditioned({ ...fit, age: 65 })).toBe(false);
    expect(isDeconditioned({ ...fit, bmi: 35.1 })).toBe(true);
    expect(isDeconditioned({ ...fit, activity: "sedentary" })).toBe(true);
    expect(isDeconditioned({ ...fit, activity: "light" })).toBe(true);
    expect(isDeconditioned({ ...fit, activity: "sedentary", experience: "intermediate" })).toBe(false);
  });

  it("uses moderate rep ranges whatever the goal (no heavy low-rep work)", () => {
    for (const goal of ["strength", "hypertrophy", "fat_loss"] as const) {
      const reps = repRanges(goal, ["strength"], { deconditioned: true });
      expect(reps.compound).toEqual({ min: 8, max: 12 });
      expect(reps.firstCompound).toBeUndefined();
    }
  });

  it("an 85-year-old at BMI 59 gets the deconditioned plan and a note about it", () => {
    const g = buildTrainingGuidelines(
      {
        birthYear: 1941,
        sex: "female",
        heightCm: 155,
        weightKg: 142,
        bodyFatPct: null,
        activityLevel: "sedentary",
        goal: "strength",
        experience: "beginner",
        daysPerWeek: 3,
        sessionMinutes: 45,
        injuries: null,
      },
      2026,
    );
    expect(g.safety.deconditioned).toBe(true);
    expect(g.reps.compound).toEqual({ min: 8, max: 12 });
    expect(g.safety.flags.map((f) => f.code)).toContain("gentle_start");
  });

  it("needsConservativeStart matches the guidelines", () => {
    const risk = { age: 30, bmi: 24, activity: "moderate" as const, injuries: null, experience: "intermediate" as const };
    expect(needsConservativeStart(risk)).toBe(false);
    expect(needsConservativeStart({ ...risk, activity: null })).toBe(true);
    expect(needsConservativeStart({ ...risk, injuries: "rodilla" })).toBe(true);
    expect(needsConservativeStart({ ...risk, age: 16 })).toBe(true);
  });
});

describe("activity factor", () => {
  it("already counts the training: nothing adds workout calories on top", () => {
    const g = buildTrainingGuidelines(
      {
        birthYear: 1996,
        sex: "male",
        heightCm: 180,
        weightKg: 80,
        bodyFatPct: null,
        activityLevel: "moderate",
        goal: "general",
        experience: "intermediate",
        daysPerWeek: 6,
        sessionMinutes: 90,
        injuries: null,
      },
      2026,
    );
    expect(g.body.tdeeKcal).toBe(tdee(g.body.bmrKcal!, "moderate"));
    expect(g.nutrition!.calories.target).toBe(Math.round(g.body.tdeeKcal! / 10) * 10);
  });
});
