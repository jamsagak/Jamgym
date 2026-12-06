/**
 * Plan numbers shown in the onboarding summary and given to the coach: macros,
 * water glasses, rest between sets and a conservative weight-goal timeline.
 * Pure functions; general fitness guidance only, never medical advice.
 */
import type { Goal, Sex } from "./types";

/** Rounds to a multiple of `step`, without float artifacts. */
const round = (n: number, step = 1) => Number((Math.round(n / step) * step).toFixed(2));

const KCAL_PER_G = { protein: 4, fat: 9, carbs: 4 } as const;

// ---------------------------------------------------------------------------
// Macros
// ---------------------------------------------------------------------------

export interface MacroTargets {
  proteinG: number;
  fatG: number;
  carbsG: number;
  /** Share of the daily calories per macro, whole percent. */
  pct: { protein: number; fat: number; carbs: number };
}

/** Fat: ~0.8 g per kg of bodyweight and never under 20 % of the calories. */
export const FAT_G_PER_KG = 0.8;
export const FAT_MIN_CALORIE_SHARE = 0.2;

/**
 * Splits a calorie target into macros: protein as given (from `proteinTarget`), fat
 * ~0.8 g/kg (at least 20 % of calories), carbs = the remaining calories (never < 0).
 * Grams rounded to 5 g (fat rounded up).
 */
export function macroTargets(p: { calories: number; proteinG: number; weightKg: number }): MacroTargets {
  const r5 = (n: number) => round(n, 5);
  const proteinG = r5(p.proteinG);
  // Rounded up so the 20 % floor holds after rounding.
  const fatG = Math.ceil(Math.max(p.weightKg * FAT_G_PER_KG, (p.calories * FAT_MIN_CALORIE_SHARE) / KCAL_PER_G.fat) / 5 - 1e-9) * 5;
  const remaining = p.calories - proteinG * KCAL_PER_G.protein - fatG * KCAL_PER_G.fat;
  const carbsG = Math.max(0, r5(remaining / KCAL_PER_G.carbs));
  const total = proteinG * KCAL_PER_G.protein + fatG * KCAL_PER_G.fat + carbsG * KCAL_PER_G.carbs;
  const pct = (g: number, kcalPerG: number) => (total > 0 ? Math.round(((g * kcalPerG) / total) * 100) : 0);
  return {
    proteinG,
    fatG,
    carbsG,
    pct: { protein: pct(proteinG, KCAL_PER_G.protein), fat: pct(fatG, KCAL_PER_G.fat), carbs: pct(carbsG, KCAL_PER_G.carbs) },
  };
}

// ---------------------------------------------------------------------------
// Water
// ---------------------------------------------------------------------------

export const GLASS_ML = 250;

/** Number of 250 ml glasses that cover `liters` (rounded up). */
export function waterGlasses(liters: number): number {
  return Math.ceil(Math.round(liters * 1000) / GLASS_ML);
}

// ---------------------------------------------------------------------------
// Rest between sets
// ---------------------------------------------------------------------------

export interface RestGuidance {
  /** Seconds. */
  min: number;
  max: number;
  explanation: string;
}

/** Strength 2–3 min, hypertrophy 1.5–2 min, fat loss / general / recomposition 1–1.5 min. */
export function restBetweenSets(goal: Goal): RestGuidance {
  if (goal === "strength") {
    return { min: 120, max: 180, explanation: "Descansos largos para rendir al máximo en cada serie pesada." };
  }
  if (goal === "hypertrophy") {
    return { min: 90, max: 120, explanation: "Descanso suficiente para mantener la calidad de las series." };
  }
  return { min: 60, max: 90, explanation: "Descansos cortos: sesiones más dinámicas sin perder la técnica." };
}

// ---------------------------------------------------------------------------
// Weight-goal timeline
// ---------------------------------------------------------------------------

/** Conservative weekly rates, as a fraction of bodyweight. */
export const WEIGHT_RATES = {
  loss: { min: 0.005, max: 0.01 },
  gain: { min: 0.0025, max: 0.005 },
} as const;

/** Below this difference (kg) the goal is treated as maintaining the current weight. */
export const MAINTAIN_TOLERANCE_KG = 0.5;

export const HEALTHY_BMI_MIN = 18.5;

export type WeightGoalKind = "maintain" | "loss" | "gain" | "unrealistic";

export interface WeightGoalTimeline {
  kind: WeightGoalKind;
  currentKg: number;
  targetKg: number;
  /** Signed kg (target − current). */
  deltaKg: number;
  /** Weeks needed at the fast and the slow conservative rate; null for maintain / unrealistic. */
  weeks: { min: number; max: number } | null;
  /** Estimated YYYY-MM-DD dates (fast → slow); null without a start date or when there is no estimate. */
  dates: { from: string; to: string } | null;
  /** Weekly change used (kg/week, fast and slow). */
  weeklyKg: { min: number; max: number } | null;
  warning: string | null;
}

function addWeeks(date: string, weeks: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) + weeks * 7 * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * Estimated time to go from the current to the target weight at conservative rates:
 * losing 0.5–1 % of bodyweight per week, gaining 0.25–0.5 % per week (rates applied to
 * the mid-point weight). A target with BMI < 18.5 gets a warning instead of a date.
 */
export function weightGoalTimeline(p: {
  currentKg: number;
  targetKg: number;
  heightCm: number | null;
  startDate: string | null;
}): WeightGoalTimeline {
  const deltaKg = round(p.targetKg - p.currentKg, 0.1);
  const base = { currentKg: p.currentKg, targetKg: p.targetKg, deltaKg };
  const none = { weeks: null, dates: null, weeklyKg: null };

  if (p.heightCm !== null && deltaKg < 0) {
    const m = p.heightCm / 100;
    const targetBmi = p.targetKg / (m * m);
    if (targetBmi < HEALTHY_BMI_MIN) {
      return {
        ...base,
        ...none,
        kind: "unrealistic",
        warning: `Ese peso objetivo queda por debajo de un IMC de 18,5 (bajo peso). Te recomendamos un objetivo de al menos ${String(Math.ceil(HEALTHY_BMI_MIN * m * m * 2) / 2).replace(".", ",")} kg y consultarlo con un profesional de la salud.`,
      };
    }
  }
  if (Math.abs(deltaKg) < MAINTAIN_TOLERANCE_KG) {
    return { ...base, ...none, kind: "maintain", warning: null };
  }

  const kind = deltaKg < 0 ? "loss" : "gain";
  const rates = WEIGHT_RATES[kind];
  const mid = (p.currentKg + p.targetKg) / 2;
  const fastKg = mid * rates.max;
  const slowKg = mid * rates.min;
  const weeks = { min: Math.ceil(Math.abs(deltaKg) / fastKg), max: Math.ceil(Math.abs(deltaKg) / slowKg) };
  return {
    ...base,
    kind,
    weeks,
    weeklyKg: { min: round(slowKg, 0.05), max: round(fastKg, 0.05) },
    dates: p.startDate ? { from: addWeeks(p.startDate, weeks.min), to: addWeeks(p.startDate, weeks.max) } : null,
    warning: null,
  };
}

// ---------------------------------------------------------------------------
// Recommended weight
// ---------------------------------------------------------------------------

export const WEIGHT_RECOMMENDATION_DISCLAIMER =
  "Son referencias orientativas; la composición corporal importa más que el número de la báscula.";

interface KgRange {
  min: number;
  max: number;
}

/** Healthy BMI band by age: 18.5–24.9 for adults, 22–27 from 65 on. */
export function healthyBmiBand(age: number | null): KgRange {
  return age !== null && age >= 65 ? { min: 22, max: 27 } : { min: HEALTHY_BMI_MIN, max: 24.9 };
}

/** Healthy body-fat band (%) by sex and age; unknown age uses the under-40 band. */
export function healthyBodyFatBand(sex: Sex, age: number | null): KgRange {
  const a = age ?? 0;
  if (sex === "male") return a >= 60 ? { min: 19, max: 24 } : a >= 40 ? { min: 17, max: 22 } : { min: 15, max: 20 };
  return a >= 60 ? { min: 26, max: 32 } : a >= 40 ? { min: 24, max: 30 } : { min: 22, max: 28 };
}

export type BodyFatStatus = "below" | "within" | "above";
export type MilestoneKind = "lose" | "gain" | "maintain" | "build";

export interface WeightRecommendation {
  /** Level 1: weight range for a healthy BMI at this height. Null for minors or without height. */
  healthy: (KgRange & { bmi: KgRange; label: string; note: string | null }) | null;
  /** Level 2: weight range keeping the current lean mass at a healthy body-fat %. The most precise reference. */
  bodyFat: (KgRange & { targetBodyFatPct: KgRange; leanMassKg: number; status: BodyFatStatus; label: string; note: string }) | null;
  /** Level 3: first realistic milestone from the current weight. */
  milestone: (KgRange & { kind: MilestoneKind; label: string }) | null;
  /** Whole kg; the milestone mid-point when losing, otherwise around the current weight. */
  suggestedTargetKg: number | null;
  /** Why a level is missing (e.g. under 18). */
  notes: string[];
  disclaimer: string;
}

export interface WeightRecommendationInput {
  heightCm: number | null;
  weightKg: number | null;
  age: number | null;
  sex: Sex | null;
  bodyFatPct: number | null;
  goal: Goal | null;
}

const fmt = (n: number) => String(n).replace(".", ",");
const positive = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

export const MINOR_WEIGHT_NOTE =
  "En menores de 18 años el peso saludable se valora con percentiles de IMC por edad y sexo: consúltalo con tu pediatra o médico.";

/**
 * Recommended weight in three levels:
 * 1. Healthy range by height (BMI 18.5–24.9; 22–27 from 65 on; none under 18).
 * 2. Range by body fat (when known): lean mass ÷ (1 − target body fat) for the healthy
 *    body-fat band of the user's sex and age.
 * 3. First milestone: above the healthy BMI band → lose 5–10 % (never below the healthy
 *    lower bound); below it → reach the lower bound; inside → maintain ± 2 kg, or for
 *    hypertrophy a modest 2–5 % gain capped at the healthy upper bound.
 *
 * Body-fat judgment: a known body fat at or under its healthy band means the BMI is
 * inflated by muscle, so an "overweight" BMI does not trigger a loss milestone (maintain
 * instead). For hypertrophy, body fat under the band also lifts the BMI cap on the gain:
 * a lean lifter has room to add muscle even past BMI 25.
 *
 * Missing inputs drop the levels that need them. General guidance, not medical advice.
 */
export function recommendWeight(p: WeightRecommendationInput): WeightRecommendation {
  const notes: string[] = [];
  const weight = positive(p.weightKg) ? p.weightKg : null;
  const height = positive(p.heightCm) ? p.heightCm : null;
  const bf = positive(p.bodyFatPct) && p.bodyFatPct < 100 ? p.bodyFatPct : null;
  const minor = p.age !== null && p.age < 18;
  const empty = { healthy: null, bodyFat: null, milestone: null, disclaimer: WEIGHT_RECOMMENDATION_DISCLAIMER };

  if (minor) {
    notes.push(MINOR_WEIGHT_NOTE);
    return { ...empty, suggestedTargetKg: weight !== null ? Math.round(weight) : null, notes };
  }

  // Level 1: healthy range by height.
  let healthy: WeightRecommendation["healthy"] = null;
  if (height !== null) {
    const m2 = (height / 100) ** 2;
    const band = healthyBmiBand(p.age);
    const senior = band.min !== HEALTHY_BMI_MIN;
    healthy = {
      min: Math.round(band.min * m2),
      max: Math.round(band.max * m2),
      bmi: band,
      label: `Rango saludable para ${Math.round(height)} cm (IMC ${fmt(band.min)}–${fmt(band.max)}${senior ? ", a partir de 65 años" : ""})`,
      note: senior ? "A partir de los 65 años un IMC algo más alto (22–27) se asocia a mejor salud." : null,
    };
  }

  // Level 2: range by body fat.
  let bodyFat: WeightRecommendation["bodyFat"] = null;
  if (weight !== null && bf !== null && p.sex !== null) {
    const band = healthyBodyFatBand(p.sex, p.age);
    const lean = weight * (1 - bf / 100);
    const status: BodyFatStatus = bf < band.min ? "below" : bf > band.max ? "above" : "within";
    bodyFat = {
      min: Math.round(lean / (1 - band.min / 100)),
      max: Math.round(lean / (1 - band.max / 100)),
      targetBodyFatPct: band,
      leanMassKg: round(lean, 0.1),
      status,
      label: `Con tu músculo actual y ${band.min}–${band.max} % de grasa`,
      note:
        status === "within"
          ? "Tu % de grasa ya está en un rango saludable."
          : status === "below"
            ? "Tu % de grasa ya es bajo: no necesitas bajar de peso."
            : "Tiene en cuenta tu músculo, no solo tu peso.",
    };
  }

  // Level 3: first realistic milestone (needs the BMI).
  let milestone: WeightRecommendation["milestone"] = null;
  if (weight !== null && height !== null && healthy !== null) {
    const bmiValue = round(weight / (height / 100) ** 2, 0.1);
    const leanBody = bodyFat !== null && bodyFat.status !== "above";
    if (bmiValue > healthy.bmi.max && !leanBody) {
      milestone = {
        kind: "lose",
        min: Math.max(Math.round(weight * 0.9), healthy.min),
        max: Math.max(Math.round(weight * 0.95), healthy.min),
        label: "Primera meta: bajar un 5–10 %",
      };
    } else if (bmiValue < healthy.bmi.min) {
      milestone = { kind: "gain", min: healthy.min, max: healthy.min, label: "Primera meta: subir al rango saludable" };
    } else {
      const lowFat = bodyFat?.status === "below";
      const cap = lowFat ? Infinity : healthy.max;
      const buildMax = Math.min(Math.round(weight * 1.05), cap);
      const buildMin = Math.min(Math.round(weight * 1.02), buildMax);
      if (p.goal === "hypertrophy" && buildMin > Math.round(weight)) {
        milestone = {
          kind: "build",
          min: buildMin,
          max: buildMax,
          label: lowFat ? "Primera meta: ganar un 2–5 % (con poca grasa tienes margen)" : "Primera meta: ganar un 2–5 % de músculo",
        };
      } else {
        // Inside the BMI band the ± 2 kg stays inside it; a lean body above it keeps its weight.
        const withinBmi = bmiValue <= healthy.bmi.max;
        milestone = {
          kind: "maintain",
          min: withinBmi ? Math.max(Math.round(weight - 2), healthy.min) : Math.round(weight - 2),
          max: withinBmi ? Math.min(Math.round(weight + 2), healthy.max) : Math.round(weight + 2),
          label: leanBody && !withinBmi ? "Mantener tu peso: tu % de grasa es saludable" : "Mantener tu peso (± 2 kg)",
        };
      }
    }
  } else if (height === null) {
    notes.push("Indica tu estatura para calcular el rango saludable.");
  }

  let suggestedTargetKg: number | null = weight !== null ? Math.round(weight) : null;
  if (milestone?.kind === "lose") suggestedTargetKg = Math.round((milestone.min + milestone.max) / 2);
  else if (milestone?.kind === "gain") suggestedTargetKg = milestone.min;
  else if (milestone?.kind === "build") suggestedTargetKg = milestone.min;

  return { healthy, bodyFat, milestone, suggestedTargetKg, notes, disclaimer: WEIGHT_RECOMMENDATION_DISCLAIMER };
}
