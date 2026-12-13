/**
 * Body metrics and training guidelines. Pure functions that turn the onboarding
 * answers into energy estimates, a training split, rep ranges, cardio guidance and
 * safety notes. General fitness guidance only: never medical advice.
 */
import {
  macroTargets,
  recommendWeight,
  restBetweenSets,
  waterGlasses,
  weightGoalTimeline,
  type MacroTargets,
  type RestGuidance,
  type WeightGoalTimeline,
  type WeightRecommendation,
} from "./plan";
import { secondaryGoals } from "./goals";
import { formatInjuryAreas, injuryAreas } from "./injuries";
import type { ActivityLevel, Experience, Goal, Sex } from "./types";

/** Rounds to a multiple of `step`, without float artifacts (24.700000000000003). */
const round = (n: number, step = 1) => Number((Math.round(n / step) * step).toFixed(2));

// ---------------------------------------------------------------------------
// Body metrics
// ---------------------------------------------------------------------------

export function ageFromBirthYear(birthYear: number, currentYear: number): number {
  return Math.max(0, currentYear - birthYear);
}

/** Body-mass index (kg/m²), one decimal. */
export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100;
  return round(weightKg / (m * m), 0.1);
}

export type BmiCategory = "underweight" | "normal" | "overweight" | "obesity_1" | "obesity_2" | "obesity_3";

export const BMI_CATEGORY_LABELS: Record<BmiCategory, string> = {
  underweight: "Bajo peso",
  normal: "Peso normal",
  overweight: "Sobrepeso",
  obesity_1: "Obesidad grado I",
  obesity_2: "Obesidad grado II",
  obesity_3: "Obesidad grado III",
};

/** WHO adult categories. */
export function bmiCategory(value: number): BmiCategory {
  if (value < 18.5) return "underweight";
  if (value < 25) return "normal";
  if (value < 30) return "overweight";
  if (value < 35) return "obesity_1";
  if (value < 40) return "obesity_2";
  return "obesity_3";
}

/** Simplified CDC adult categories, used by the summary gauge. */
export type BmiBand = "underweight" | "normal" | "overweight" | "obesity";

export const BMI_BANDS: { band: BmiBand; label: string; from: number; to: number }[] = [
  { band: "underweight", label: "Bajo peso", from: 15, to: 18.5 },
  { band: "normal", label: "Normal", from: 18.5, to: 25 },
  { band: "overweight", label: "Sobrepeso", from: 25, to: 30 },
  { band: "obesity", label: "Obesidad", from: 30, to: 40 },
];

export interface BmiGauge {
  band: BmiBand;
  label: string;
  /** Marker position on a 15–40 scale, 0–100 (clamped). */
  positionPct: number;
}

/** CDC adult BMI bands (< 18.5, 18.5–24.9, 25–29.9, ≥ 30) and where the value sits on the gauge. */
export function bmiGauge(value: number): BmiGauge {
  const first = BMI_BANDS[0]!;
  const last = BMI_BANDS[BMI_BANDS.length - 1]!;
  const found = BMI_BANDS.find((b) => value < b.to) ?? last;
  const pct = ((value - first.from) / (last.to - first.from)) * 100;
  return { band: found.band, label: found.label, positionPct: Math.min(100, Math.max(0, round(pct, 0.1))) };
}

/** Mifflin–St Jeor basal metabolic rate (kcal/day). */
export function bmrMifflinStJeor(p: { weightKg: number; heightCm: number; age: number; sex: Sex }): number {
  const base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age;
  return Math.round(base + (p.sex === "male" ? 5 : -161));
}

export function leanMassKg(weightKg: number, bodyFatPct: number): number {
  return round(weightKg * (1 - bodyFatPct / 100), 0.1);
}

/** Katch–McArdle basal metabolic rate (kcal/day) from lean mass. */
export function bmrKatchMcArdle(leanKg: number): number {
  return Math.round(370 + 21.6 * leanKg);
}

export const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

/**
 * Total daily energy: BMR × an activity factor. The factors already include exercise, so the
 * activity question counts the training too (nothing else adds workout calories on top).
 */
export function tdee(bmrKcal: number, activity: ActivityLevel): number {
  return Math.round(bmrKcal * ACTIVITY_FACTORS[activity]);
}

// ---------------------------------------------------------------------------
// Nutrition (rough guides)
// ---------------------------------------------------------------------------

export interface Range {
  min: number;
  max: number;
}

export interface CalorieTarget extends Range {
  target: number;
  explanation: string;
}

export const MINOR_CALORIES_EXPLANATION =
  "Calorías de mantenimiento: a tu edad sigues creciendo, así que no recomendamos comer de menos. Come suficiente para crecer, entrenar y recuperarte.";

/**
 * Daily calories by goal: fat loss ≈ TDEE −15–20 % (never below BMR), recomposition
 * ≈ −10 % (never below BMR), hypertrophy ≈ +5–10 %, strength / general ≈ maintenance
 * (±5 %). Minors (under 18) always get maintenance: no deficits while growing. Rounded to 10 kcal.
 */
export function calorieTarget(tdeeKcal: number, bmrKcal: number, goal: Goal, opts: { minor?: boolean } = {}): CalorieTarget {
  const r10 = (n: number) => round(n, 10);
  if (opts.minor) {
    return { min: r10(tdeeKcal * 0.95), max: r10(tdeeKcal * 1.05), target: r10(tdeeKcal), explanation: MINOR_CALORIES_EXPLANATION };
  }
  if (goal === "fat_loss") {
    const min = r10(Math.max(bmrKcal, tdeeKcal * 0.8));
    const max = r10(Math.max(bmrKcal, tdeeKcal * 0.85));
    const target = r10(Math.max(bmrKcal, tdeeKcal * 0.825));
    const floored = tdeeKcal * 0.8 < bmrKcal;
    return {
      min,
      max,
      target,
      explanation: floored
        ? "Déficit suave para perder grasa, sin bajar de tu metabolismo basal."
        : "Déficit del 15–20 % para perder grasa conservando músculo.",
    };
  }
  if (goal === "recomposition") {
    return {
      min: r10(Math.max(bmrKcal, tdeeKcal * 0.85)),
      max: r10(Math.max(bmrKcal, tdeeKcal * 0.95)),
      target: r10(Math.max(bmrKcal, tdeeKcal * 0.9)),
      explanation: "Déficit ligero (~10 %) para perder grasa mientras el entrenamiento de fuerza construye músculo.",
    };
  }
  if (goal === "hypertrophy") {
    return {
      min: r10(tdeeKcal * 1.05),
      max: r10(tdeeKcal * 1.1),
      target: r10(tdeeKcal * 1.075),
      explanation: "Ligero superávit (+5–10 %) para construir músculo sin ganar grasa de más.",
    };
  }
  return {
    min: r10(tdeeKcal * 0.95),
    max: r10(tdeeKcal * 1.05),
    target: r10(tdeeKcal),
    explanation: "Calorías de mantenimiento: suficiente energía para entrenar y recuperarte.",
  };
}

export interface ProteinTarget extends Range {
  target: number;
  basis: "lean_mass" | "bodyweight" | "reference_weight";
  explanation: string;
}

const PROTEIN_G_PER_KG: Record<Goal, number> = {
  fat_loss: 2.0,
  recomposition: 2.0,
  hypertrophy: 1.8,
  strength: 1.8,
  general: 1.6,
};

/**
 * Protein 1.6–2.2 g per kg of bodyweight. With a known body-fat % the target is
 * based on lean mass (~2.2–2.6 g/kg lean, capped at 2.2 g/kg total); with BMI ≥ 30
 * and no body-fat data it uses the weight at BMI 25 as reference.
 */
export function proteinTarget(p: {
  weightKg: number;
  heightCm: number | null;
  bodyFatPct: number | null;
  goal: Goal;
}): ProteinTarget {
  const r5 = (n: number) => round(n, 5);
  if (p.bodyFatPct !== null) {
    const lean = leanMassKg(p.weightKg, p.bodyFatPct);
    const cap = p.weightKg * 2.2;
    const perLean = p.goal === "general" ? 2.2 : 2.4;
    return {
      min: r5(Math.min(cap, lean * 2.0)),
      max: r5(Math.min(cap, lean * 2.6)),
      target: r5(Math.min(cap, lean * perLean)),
      basis: "lean_mass",
      explanation: `Calculado sobre tu masa magra (~${String(lean).replace(".", ",")} kg).`,
    };
  }
  let reference = p.weightKg;
  let basis: ProteinTarget["basis"] = "bodyweight";
  if (p.heightCm !== null && bmi(p.weightKg, p.heightCm) >= 30) {
    const m = p.heightCm / 100;
    reference = 25 * m * m;
    basis = "reference_weight";
  }
  return {
    min: r5(reference * 1.6),
    max: r5(reference * 2.2),
    target: r5(reference * PROTEIN_G_PER_KG[p.goal]),
    basis,
    explanation:
      basis === "reference_weight"
        ? "Calculado sobre un peso de referencia saludable para no pasarte de proteína."
        : "Entre 1,6 y 2,2 g por kg de peso corporal, repartidos en 3–5 comidas.",
  };
}

/** Rough daily water guide: ~35 ml per kg, in litres (one decimal). */
export function waterLiters(weightKg: number): number {
  return round((weightKg * 35) / 1000, 0.1);
}

// ---------------------------------------------------------------------------
// Training split
// ---------------------------------------------------------------------------

export type SplitCode = "full_body" | "upper_lower" | "upper_lower_cardio" | "upper_lower_ppl" | "push_pull_legs";
export type DayFocus = "full_body" | "upper" | "lower" | "push" | "pull" | "legs" | "cardio";

export const DAY_FOCUS_TITLES: Record<DayFocus, string> = {
  full_body: "Cuerpo completo",
  upper: "Torso",
  lower: "Pierna",
  push: "Empuje",
  pull: "Tirón",
  legs: "Pierna",
  cardio: "Cardio y core",
};

export interface SplitRecommendation {
  code: SplitCode;
  label: string;
  /** One focus per training day, in order. Length = days per week. */
  dayFocus: DayFocus[];
  exercisesPerSession: Range;
  setsPerExercise: number;
  weeklySetsPerMuscle: Range;
  explanation: string;
}

const SPLIT_LABELS: Record<SplitCode, string> = {
  full_body: "Cuerpo completo",
  upper_lower: "Torso / Pierna",
  upper_lower_cardio: "Torso / Pierna + cardio",
  upper_lower_ppl: "Torso / Pierna + Empuje / Tirón / Pierna",
  push_pull_legs: "Empuje / Tirón / Pierna",
};

export function exercisesPerSession(sessionMinutes: number): Range {
  if (sessionMinutes <= 30) return { min: 3, max: 4 };
  if (sessionMinutes <= 45) return { min: 4, max: 5 };
  if (sessionMinutes <= 60) return { min: 5, max: 6 };
  if (sessionMinutes <= 75) return { min: 6, max: 7 };
  return { min: 7, max: 8 };
}

export function weeklySetsPerMuscle(experience: Experience): Range {
  if (experience === "beginner") return { min: 8, max: 10 };
  if (experience === "intermediate") return { min: 12, max: 16 };
  return { min: 16, max: 20 };
}

/**
 * 1–3 days → full body; 4 → upper/lower; 5 → upper/lower + push/pull/legs; 6 → push/pull/legs
 * twice (beginners on 5–6 days: upper/lower plus cardio days). Every muscle, legs included,
 * gets about two sessions a week. A 7th day is always light cardio / active recovery.
 */
export function recommendSplit(daysPerWeek: number, sessionMinutes: number, experience: Experience): SplitRecommendation {
  const days = Math.min(7, Math.max(1, Math.round(daysPerWeek)));
  const strengthDays = Math.min(days, 6);
  let code: SplitCode;
  let dayFocus: DayFocus[];
  let explanation: string;

  if (strengthDays <= 3) {
    code = "full_body";
    dayFocus = Array.from({ length: strengthDays }, () => "full_body" as const);
    explanation = `Con ${strengthDays} ${strengthDays === 1 ? "día" : "días"} a la semana, entrenar todo el cuerpo en cada sesión te da la mejor frecuencia por músculo.`;
  } else if (strengthDays === 4) {
    code = "upper_lower";
    dayFocus = ["upper", "lower", "upper", "lower"];
    explanation = "Con 4 días, torso/pierna trabaja cada músculo dos veces por semana con buena recuperación.";
  } else if (experience === "beginner") {
    code = "upper_lower_cardio";
    dayFocus = strengthDays === 5 ? ["upper", "lower", "cardio", "upper", "lower"] : ["upper", "lower", "cardio", "upper", "lower", "cardio"];
    explanation =
      "Como estás empezando, 4 días de fuerza (torso/pierna) son suficientes; los demás días hacemos cardio y core para que te recuperes.";
  } else if (strengthDays === 5) {
    // Push/pull/legs over 5 days would train legs once; upper/lower first gives every muscle 2 days.
    code = "upper_lower_ppl";
    dayFocus = ["upper", "lower", "push", "pull", "legs"];
    explanation = "Con 5 días, torso/pierna y luego empuje/tirón/pierna entrena cada músculo, piernas incluidas, 2 veces por semana.";
  } else {
    code = "push_pull_legs";
    dayFocus = ["push", "pull", "legs", "push", "pull", "legs"];
    explanation = "Con 6 días, empuje/tirón/pierna reparte el volumen y entrena cada músculo 2 veces por semana.";
  }
  if (days === 7) {
    dayFocus = [...dayFocus, "cardio"];
    explanation += " El séptimo día es cardio suave o recuperación activa: el descanso también hace progresar.";
  }

  const sets = weeklySetsPerMuscle(experience);
  return {
    code,
    label: SPLIT_LABELS[code],
    dayFocus,
    exercisesPerSession: exercisesPerSession(sessionMinutes),
    setsPerExercise: experience === "advanced" && sessionMinutes > 45 ? 4 : 3,
    weeklySetsPerMuscle: sets,
    explanation,
  };
}

// ---------------------------------------------------------------------------
// Rep ranges and cardio
// ---------------------------------------------------------------------------

export interface RepRanges {
  compound: Range;
  accessory: Range;
  /**
   * Set when strength is a secondary goal: the first compound lift of each day uses
   * this (strength) range with long rests instead of `compound`.
   */
  firstCompound?: Range;
  explanation: string;
}

const STRENGTH_COMPOUND: Range = { min: 3, max: 6 };

const GENTLE_REPS: RepRanges = {
  compound: { min: 8, max: 12 },
  accessory: { min: 10, max: 15 },
  explanation: "Cargas moderadas para ganar base con seguridad: básicos a 8–12 repeticiones y accesorios a 10–15, sin llegar al fallo.",
};

/**
 * Rep ranges by primary goal. Strength as a secondary goal (primary not strength)
 * adds `firstCompound`: the day's first main lift at 3–6 reps with 2–3 min rests.
 * A deconditioned start (see isDeconditioned) always uses moderate loads: no heavy
 * low-rep work, whatever the goal.
 */
export function repRanges(goal: Goal, secondary: readonly Goal[] = [], opts: { deconditioned?: boolean } = {}): RepRanges {
  if (opts.deconditioned) return GENTLE_REPS;
  const base = primaryRepRanges(goal);
  if (goal === "strength" || !secondary.includes("strength")) return base;
  return {
    ...base,
    firstCompound: STRENGTH_COMPOUND,
    explanation: `${base.explanation} Para ganar fuerza, el primer básico de cada día va a 3–6 repeticiones con descansos largos (2–3 min).`,
  };
}

function primaryRepRanges(goal: Goal): RepRanges {
  if (goal === "strength") {
    return {
      compound: STRENGTH_COMPOUND,
      accessory: { min: 6, max: 10 },
      explanation: "Básicos pesados a 3–6 repeticiones con descansos largos (2–3 min); accesorios a 6–10.",
    };
  }
  // Recomposition trains like hypertrophy (the deficit is small).
  if (goal === "hypertrophy" || goal === "recomposition") {
    return {
      compound: { min: 6, max: 12 },
      accessory: { min: 10, max: 15 },
      explanation: "Básicos a 6–12 repeticiones y accesorios a 10–15, cerca del fallo (1–3 en reserva).",
    };
  }
  return {
    compound: { min: 8, max: 12 },
    accessory: { min: 10, max: 15 },
    explanation: "Rangos de 8–15 repeticiones: buen estímulo con cargas manejables y descansos cortos.",
  };
}

export interface CardioGuidance {
  sessionsPerWeek: Range;
  minutesPerSession: Range;
  modality: string;
  explanation: string;
}

/**
 * Cardio by activity level and goal (recomposition is treated like general fitness).
 * Fat loss as a secondary goal gets the fat-loss cardio too (calories stay on the
 * primary goal). Sedentary starts with short walks (matches the cardio engine's
 * 10-minute start). */
export function cardioGuidance(activity: ActivityLevel, goal: Goal, secondary: readonly Goal[] = []): CardioGuidance {
  const fatLoss = goal === "fat_loss" || secondary.includes("fat_loss");
  if (activity === "sedentary") {
    return {
      sessionsPerWeek: fatLoss ? { min: 3, max: 4 } : { min: 2, max: 3 },
      minutesPerSession: { min: 10, max: 20 },
      modality: "Caminata a ritmo cómodo",
      explanation:
        "Empieza caminando 10–20 minutos; sube unos minutos cada semana. Lo importante ahora es crear el hábito.",
    };
  }
  if (activity === "light") {
    return {
      sessionsPerWeek: fatLoss ? { min: 3, max: 4 } : { min: 2, max: 3 },
      minutesPerSession: { min: 20, max: 30 },
      modality: "Caminata rápida, bici o elíptica",
      explanation: "Cardio moderado de 20–30 minutos para mejorar tu resistencia y salud cardiovascular.",
    };
  }
  if (activity === "very_active") {
    return {
      sessionsPerWeek: fatLoss ? { min: 2, max: 3 } : { min: 1, max: 2 },
      minutesPerSession: { min: 20, max: 30 },
      modality: "Cardio suave (zona 2)",
      explanation: "Ya te mueves mucho: poco cardio extra y suave, para no comprometer la recuperación.",
    };
  }
  // moderate / active
  if (fatLoss) {
    return {
      sessionsPerWeek: { min: 3, max: 4 },
      minutesPerSession: { min: 25, max: 40 },
      modality: "Caminata inclinada, bici o elíptica",
      explanation: "3–4 sesiones de cardio moderado ayudan al déficit sin restar fuerza.",
    };
  }
  return {
    sessionsPerWeek: { min: 2, max: 3 },
    minutesPerSession: { min: 20, max: 30 },
    modality: goal === "strength" ? "Cardio suave (zona 2)" : "Caminata rápida, bici o elíptica",
    explanation: "2–3 sesiones de cardio moderado para salud y recuperación.",
  };
}

// ---------------------------------------------------------------------------
// Safety
// ---------------------------------------------------------------------------

export type SafetyFlagCode = "minor" | "age_50_plus" | "bmi_35_plus" | "gentle_start" | "sedentary_injuries" | "injuries";

export interface SafetyFlag {
  code: SafetyFlagCode;
  message: string;
}

/** Under 18: maintenance calories, youth BMI percentiles instead of adult bands. */
export function isMinor(age: number | null): boolean {
  return age !== null && age < 18;
}

/**
 * A deconditioned or higher-risk start: over 65, BMI over 35, or a beginner who moves little
 * (sedentary or lightly active). The starter routine then uses machine and dumbbell variants
 * instead of barbell squats, deadlifts and pull-ups, with moderate rep ranges.
 */
export function isDeconditioned(p: { age: number | null; bmi: number | null; activity: ActivityLevel | null; experience: Experience }): boolean {
  if (p.age !== null && p.age > 65) return true;
  if (p.bmi !== null && p.bmi > 35) return true;
  return p.experience === "beginner" && (p.activity === "sedentary" || p.activity === "light");
}

export const SAFETY_DISCLAIMER =
  "Estas guías son orientativas y no son consejo médico. Si sientes dolor, mareo o algo no va bien, para y consulta a un profesional de la salud.";

export function safetyFlags(p: {
  age: number | null;
  bmi: number | null;
  activity: ActivityLevel | null;
  injuries: string | null;
  /** Optional: adds the gentle-start note for deconditioned beginners. */
  experience?: Experience;
}): SafetyFlag[] {
  const flags: SafetyFlag[] = [];
  const hasInjuries = Boolean(p.injuries?.trim());
  if (isMinor(p.age)) {
    flags.push({
      code: "minor",
      message:
        "Como tienes menos de 18 años, tu plan es de mantenimiento: nada de dietas para bajar de peso mientras creces. Prioriza la técnica con cargas moderadas, entrena con la supervisión de un entrenador y, si quieres cambiar tu peso, consúltalo con tu médico.",
    });
  }
  if (p.age !== null && p.age >= 50) {
    flags.push({
      code: "age_50_plus",
      message: "A partir de los 50, empieza suave, calienta bien y prioriza la técnica. Si hace tiempo que no entrenas, consulta antes con tu médico.",
    });
  }
  if (p.bmi !== null && p.bmi >= 35) {
    flags.push({
      code: "bmi_35_plus",
      message: "Empezaremos con cargas bajas y cardio de bajo impacto (caminar, bici, elíptica) para cuidar tus articulaciones.",
    });
  }
  if (p.experience && isDeconditioned({ age: p.age, bmi: p.bmi, activity: p.activity, experience: p.experience })) {
    flags.push({
      code: "gentle_start",
      message:
        "Tu rutina inicial usa máquinas y mancuernas en lugar de sentadilla con barra, peso muerto y dominadas, con cargas moderadas. Cuando ganes base, tu entrenador te ayuda a pasar a la barra.",
    });
  }
  // Honest about what the app does: the starter routine only leaves out exercises for the
  // areas it recognizes, and the gym's trainers only know what the member tells them.
  const areas = injuryAreas(p.injuries);
  const routineNote = areas.length
    ? `Dejamos fuera de tu rutina inicial los ejercicios que más cargan ${formatInjuryAreas(areas)}.`
    : "";
  const trainerNote = "Tu entrenador lo tendrá en cuenta: avísale en recepción.";
  if (p.activity === "sedentary" && hasInjuries) {
    flags.push({
      code: "sedentary_injuries",
      message: [
        "Vienes de poca actividad y con molestias: empieza muy progresivo.",
        routineNote,
        trainerNote,
        "Si algo duele, para y consulta a un fisioterapeuta.",
      ]
        .filter(Boolean)
        .join(" "),
    });
  } else if (hasInjuries) {
    flags.push({
      code: "injuries",
      message: [routineNote, trainerNote, "Si aparece dolor, para y consulta a un profesional."].filter(Boolean).join(" "),
    });
  }
  return flags;
}

// ---------------------------------------------------------------------------
// Everything together
// ---------------------------------------------------------------------------

export interface GuidelinesInput {
  birthYear: number | null;
  sex: Sex | null;
  heightCm: number | null;
  weightKg: number | null;
  bodyFatPct: number | null;
  activityLevel: ActivityLevel | null;
  /** Primary goal: drives calories, protein, rest and the weight recommendation. */
  goal: Goal;
  /** Every chosen goal (optional; defaults to [goal]). Secondary goals tune reps and cardio. */
  goals?: readonly Goal[] | null;
  experience: Experience;
  daysPerWeek: number;
  sessionMinutes: number | null;
  injuries: string | null;
  /** Optional weight goal; with `startDate` (YYYY-MM-DD) the timeline gets estimated dates. */
  targetWeightKg?: number | null;
  startDate?: string | null;
}

export interface BodySummary {
  age: number | null;
  /** Under 18: the adult BMI bands do not apply (bmiCategory, bmiLabel and bmiGauge are null). */
  minor: boolean;
  bmi: number | null;
  bmiCategory: BmiCategory | null;
  bmiLabel: string | null;
  bmiGauge: BmiGauge | null;
  leanMassKg: number | null;
  bmrMifflin: number | null;
  bmrKatchMcArdle: number | null;
  /** Katch–McArdle when body fat is known, otherwise Mifflin–St Jeor. */
  bmrKcal: number | null;
  tdeeKcal: number | null;
}

export interface NutritionGuidelines {
  calories: CalorieTarget;
  proteinG: ProteinTarget;
  macros: MacroTargets;
  waterL: number;
  /** 250 ml glasses. */
  waterGlasses: number;
}

export interface TrainingGuidelines {
  /** Primary goal (all the numbers) and the secondary goals that tune reps and cardio. */
  goals: { primary: Goal; secondary: Goal[] };
  body: BodySummary;
  /** Null when weight/height/age/sex (or body fat) are missing. */
  nutrition: NutritionGuidelines | null;
  split: SplitRecommendation;
  reps: RepRanges;
  cardio: CardioGuidance;
  rest: RestGuidance;
  /** Null when there is no target weight (or no current weight). */
  weightGoal: WeightGoalTimeline | null;
  /** Recommended weight in three levels (healthy BMI range, body-fat range, first milestone). */
  weightRecommendation: WeightRecommendation;
  safety: {
    /** First STARTER_DAYS (2 weeks) of a new routine at RPE 6–7; it ends on its own afterwards. */
    conservativeStart: boolean;
    startRpe: Range;
    /** Machine and dumbbell variants and moderate reps (see isDeconditioned). */
    deconditioned: boolean;
    flags: SafetyFlag[];
    disclaimer: string;
  };
  /** Profile fields that are missing and limit these guidelines. */
  missing: string[];
}

export const DEFAULT_SESSION_MINUTES = 60;

/**
 * Whether a new routine starts with the 2-week conservative period (RPE 6–7): any safety flag,
 * a beginner or a sedentary athlete (a missing activity level counts as sedentary).
 */
export function needsConservativeStart(p: {
  age: number | null;
  bmi: number | null;
  activity: ActivityLevel | null;
  injuries: string | null;
  experience: Experience;
}): boolean {
  if (p.experience === "beginner" || (p.activity ?? "sedentary") === "sedentary") return true;
  return safetyFlags(p).length > 0;
}

export function buildTrainingGuidelines(input: GuidelinesInput, currentYear: number): TrainingGuidelines {
  const missing: string[] = [];
  if (input.birthYear === null) missing.push("birthYear");
  if (input.sex === null) missing.push("sex");
  if (input.heightCm === null) missing.push("heightCm");
  if (input.weightKg === null) missing.push("bodyweightKg");
  if (input.activityLevel === null) missing.push("activityLevel");
  if (input.sessionMinutes === null) missing.push("sessionMinutes");

  const age = input.birthYear !== null ? ageFromBirthYear(input.birthYear, currentYear) : null;
  const bmiValue = input.weightKg !== null && input.heightCm !== null ? bmi(input.weightKg, input.heightCm) : null;
  const minor = isMinor(age);
  // Adult BMI bands do not apply under 18 (youth BMI uses percentiles by age and sex).
  const category = bmiValue !== null && !minor ? bmiCategory(bmiValue) : null;
  const lean = input.weightKg !== null && input.bodyFatPct !== null ? leanMassKg(input.weightKg, input.bodyFatPct) : null;
  const mifflin =
    input.weightKg !== null && input.heightCm !== null && age !== null && input.sex !== null
      ? bmrMifflinStJeor({ weightKg: input.weightKg, heightCm: input.heightCm, age, sex: input.sex })
      : null;
  const katch = lean !== null ? bmrKatchMcArdle(lean) : null;
  const bmrKcal = katch ?? mifflin;
  // Missing activity level → assume sedentary (the conservative estimate).
  const activity = input.activityLevel ?? "sedentary";
  const tdeeKcal = bmrKcal !== null ? tdee(bmrKcal, activity) : null;

  let nutrition: NutritionGuidelines | null = null;
  if (bmrKcal !== null && tdeeKcal !== null && input.weightKg !== null) {
    const calories = calorieTarget(tdeeKcal, bmrKcal, input.goal, { minor });
    const proteinG = proteinTarget({
      weightKg: input.weightKg,
      heightCm: input.heightCm,
      bodyFatPct: input.bodyFatPct,
      goal: input.goal,
    });
    const waterL = waterLiters(input.weightKg);
    nutrition = {
      calories,
      proteinG,
      macros: macroTargets({ calories: calories.target, proteinG: proteinG.target, weightKg: input.weightKg }),
      waterL,
      waterGlasses: waterGlasses(waterL),
    };
  }
  // Minors get maintenance calories only, so there is no timeline towards a different weight.
  const weightGoal =
    input.weightKg !== null && input.targetWeightKg != null && !minor
      ? weightGoalTimeline({
          currentKg: input.weightKg,
          targetKg: input.targetWeightKg,
          heightCm: input.heightCm,
          startDate: input.startDate ?? null,
        })
      : null;

  const weightRecommendation = recommendWeight({
    heightCm: input.heightCm,
    weightKg: input.weightKg,
    age,
    sex: input.sex,
    bodyFatPct: input.bodyFatPct,
    goal: input.goal,
  });

  const secondary = secondaryGoals(input.goals?.length ? input.goals : [input.goal], input.goal);
  const risk = { age, bmi: bmiValue, activity: input.activityLevel, injuries: input.injuries, experience: input.experience };
  const flags = safetyFlags(risk);
  const conservativeStart = needsConservativeStart(risk);
  const deconditioned = isDeconditioned(risk);

  return {
    goals: { primary: input.goal, secondary },
    body: {
      age,
      minor,
      bmi: bmiValue,
      bmiCategory: category,
      bmiLabel: category ? BMI_CATEGORY_LABELS[category] : null,
      bmiGauge: bmiValue !== null && !minor ? bmiGauge(bmiValue) : null,
      leanMassKg: lean,
      bmrMifflin: mifflin,
      bmrKatchMcArdle: katch,
      bmrKcal,
      tdeeKcal,
    },
    nutrition,
    split: recommendSplit(input.daysPerWeek, input.sessionMinutes ?? DEFAULT_SESSION_MINUTES, input.experience),
    reps: repRanges(input.goal, secondary, { deconditioned }),
    cardio: cardioGuidance(activity, input.goal, secondary),
    rest: restBetweenSets(input.goal),
    weightGoal,
    weightRecommendation,
    safety: {
      conservativeStart,
      startRpe: conservativeStart ? { min: 6, max: 7 } : { min: 7, max: 8 },
      deconditioned,
      flags,
      disclaimer: SAFETY_DISCLAIMER,
    },
    missing,
  };
}
