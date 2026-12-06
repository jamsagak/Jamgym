/**
 * Progression engine. Pure functions that turn training history into the next
 * prescription. The AI coach is NOT allowed to invent numbers: every weight,
 * rep or cardio target it recommends comes from here.
 */
import type { Experience } from "./types";

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function clean(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Rounds a weight to the nearest multiple of the increment. */
export function roundToIncrement(weightKg: number, incrementKg: number): number {
  if (incrementKg <= 0) return clean(weightKg);
  return clean(Math.round(weightKg / incrementKg) * incrementKg);
}

/** Rounds a weight DOWN to a multiple of the increment (used for deloads). */
export function floorToIncrement(weightKg: number, incrementKg: number): number {
  if (incrementKg <= 0) return clean(weightKg);
  // Small epsilon so 45.0000001 / 2.5 does not floor to 17.
  return clean(Math.floor(weightKg / incrementKg + 1e-9) * incrementKg);
}

// ---------------------------------------------------------------------------
// Strength: double progression
// ---------------------------------------------------------------------------

export interface StrengthConfig {
  repMin: number;
  repMax: number;
  targetSets: number;
  incrementKg: number;
}

export interface SetPerformance {
  weightKg: number;
  reps: number;
  rpe: number | null;
}

export interface StrengthSession {
  performedOn: string;
  sets: SetPerformance[];
}

export type StrengthReasonCode = "start" | "increase" | "deload" | "decrease" | "add_reps";

export interface StrengthRecommendation {
  kind: StrengthReasonCode;
  reasonCode: StrengthReasonCode;
  /** `null` only for `start`: the athlete must find a working weight first. */
  weightKg: number | null;
  targetReps: number;
  sets: number;
  reason: string;
}

function topWeight(session: StrengthSession): number {
  return session.sets.reduce((max, s) => Math.max(max, s.weightKg), 0);
}

function workingSets(session: StrengthSession, weightKg: number): SetPerformance[] {
  return session.sets.filter((s) => s.weightKg === weightKg);
}

function totalReps(sets: SetPerformance[]): number {
  return sets.reduce((sum, s) => sum + s.reps, 0);
}

function kg(value: number): string {
  return `${Number(value.toFixed(2))} kg`;
}

/**
 * Double progression. `sessions` must be ordered newest first.
 *
 * 1. No history → `start`: find a weight that allows ~repMax reps with 2–3 reps in reserve.
 * 2. W = top weight of the last session; working sets = sets at W. If there are at least
 *    `targetSets` working sets, all reached `repMax`, and every RPE is null or ≤ 9 →
 *    `increase`: W + increment, target reps = repMin.
 * 3. If the last 3 sessions all used the same W and total reps at W did not increase
 *    (newest total ≤ oldest total of the three) → `deload`: W × 0.9 rounded DOWN to the
 *    increment, target repMax.
 * 4. If in each of the last 2 sessions the majority of working sets fell below repMin →
 *    `decrease` one increment (never below 0), target repMin.
 * 5. Otherwise → `add_reps`: keep W, target = min(repMax, best reps at W + 1).
 */
export function recommendStrength(
  config: StrengthConfig,
  sessions: StrengthSession[],
): StrengthRecommendation {
  const { repMin, repMax, targetSets, incrementKg } = config;
  const latest = sessions.find((s) => s.sets.length > 0);

  // Rule 1 — no history.
  if (!latest) {
    return {
      kind: "start",
      reasonCode: "start",
      weightKg: null,
      targetReps: repMax,
      sets: targetSets,
      reason: `Primera vez: busca un peso que te permita unas ${repMax} repeticiones dejando 2–3 en reserva.`,
    };
  }

  const history = sessions.filter((s) => s.sets.length > 0);
  const w = topWeight(latest);
  const working = workingSets(latest, w);

  // Rule 2 — all working sets hit the top of the range at a sustainable effort.
  const allAtTop = working.every((s) => s.reps >= repMax);
  const effortOk = working.every((s) => s.rpe === null || s.rpe <= 9);
  if (working.length >= targetSets && allAtTop && effortOk) {
    const next = roundToIncrement(w + incrementKg, incrementKg);
    return {
      kind: "increase",
      reasonCode: "increase",
      weightKg: next,
      targetReps: repMin,
      sets: targetSets,
      reason: `Completaste ${working.length}×${repMax} con ${kg(w)}: sube a ${kg(next)} y vuelve a ${repMin} repeticiones.`,
    };
  }

  // Rule 3 — stalled for 3 sessions at the same weight.
  const lastThree = history.slice(0, 3);
  if (lastThree.length === 3 && lastThree.every((s) => topWeight(s) === w)) {
    const newestTotal = totalReps(workingSets(lastThree[0]!, w));
    const oldestTotal = totalReps(workingSets(lastThree[2]!, w));
    if (newestTotal <= oldestTotal) {
      const deload = floorToIncrement(w * 0.9, incrementKg);
      return {
        kind: "deload",
        reasonCode: "deload",
        weightKg: deload,
        targetReps: repMax,
        sets: targetSets,
        reason: `Tres sesiones estancado en ${kg(w)}: descarga a ${kg(deload)} (~10 %) y apunta a ${repMax} repeticiones limpias.`,
      };
    }
  }

  // Rule 4 — the weight is too heavy two sessions in a row.
  const lastTwo = history.slice(0, 2);
  const tooHeavy = (session: StrengthSession) => {
    const sets = workingSets(session, topWeight(session));
    const below = sets.filter((s) => s.reps < repMin).length;
    return sets.length > 0 && below > sets.length / 2;
  };
  if (lastTwo.length === 2 && lastTwo.every(tooHeavy)) {
    const lower = Math.max(0, roundToIncrement(w - incrementKg, incrementKg));
    return {
      kind: "decrease",
      reasonCode: "decrease",
      weightKg: lower,
      targetReps: repMin,
      sets: targetSets,
      reason: `Dos sesiones por debajo de ${repMin} repeticiones: baja a ${kg(lower)} y consolida la técnica.`,
    };
  }

  // Rule 5 — keep the weight, add a rep.
  const bestReps = working.reduce((max, s) => Math.max(max, s.reps), 0);
  const target = Math.min(repMax, bestReps + 1);
  return {
    kind: "add_reps",
    reasonCode: "add_reps",
    weightKg: roundToIncrement(w, incrementKg),
    targetReps: target,
    sets: targetSets,
    reason: `Mantén ${kg(w)} y busca ${target} repeticiones por serie antes de subir peso.`,
  };
}

// ---------------------------------------------------------------------------
// Cardio: change one variable at a time
// ---------------------------------------------------------------------------

export interface CardioSession {
  durationMin: number;
  speedKmh: number;
  inclinePct: number;
  rpe: number | null;
}

export type CardioReasonCode =
  | "start"
  | "reduce"
  | "repeat"
  | "duration"
  | "speed"
  | "incline"
  | "maintain";

export interface CardioRecommendation {
  kind: CardioReasonCode;
  reasonCode: CardioReasonCode;
  durationMin: number;
  speedKmh: number;
  inclinePct: number;
  reason: string;
}

export const CARDIO_WALKING_SPEED_CAP_KMH = 6.5;
export const CARDIO_MAX_INCLINE_PCT = 12;

export function cardioTargetDuration(experience: Experience): number {
  return experience === "beginner" ? 30 : 45;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Cardio progression (one variable at a time, ~10 % rule).
 *
 * - No history → beginner default: 10 min, 4.0 km/h, 2 % incline.
 * - Last RPE ≥ 9 → reduce duration 10 % (keep speed and incline).
 * - Last RPE 8 (8 ≤ rpe < 9) → repeat the session.
 * - Otherwise (RPE null or ≤ 7):
 *   - duration < target (30 min beginner, 45 otherwise) → duration + max(2, ~10 %), capped at target;
 *   - else speed < 6.5 km/h (walking cap) → +0.3 km/h (capped at 6.5);
 *   - else incline < 12 % → +1 %;
 *   - else → maintain.
 */
export function recommendCardio(
  last: CardioSession | null,
  experience: Experience,
): CardioRecommendation {
  if (!last) {
    return {
      kind: "start",
      reasonCode: "start",
      durationMin: 10,
      speedKmh: 4,
      inclinePct: 2,
      reason: "Primera sesión: 10 minutos a 4 km/h con 2 % de inclinación, a ritmo cómodo.",
    };
  }

  const { durationMin, speedKmh, inclinePct, rpe } = last;
  const same = { durationMin, speedKmh, inclinePct };

  if (rpe !== null && rpe >= 9) {
    const reduced = Math.max(5, Math.round(durationMin * 0.9));
    return {
      kind: "reduce",
      reasonCode: "reduce",
      ...same,
      durationMin: reduced,
      reason: `La última sesión fue muy dura (RPE ${rpe}): baja a ${reduced} minutos manteniendo velocidad e inclinación.`,
    };
  }

  if (rpe !== null && rpe >= 8) {
    return {
      kind: "repeat",
      reasonCode: "repeat",
      ...same,
      reason: `RPE ${rpe}: repite la misma sesión hasta que se sienta más cómoda.`,
    };
  }

  const target = cardioTargetDuration(experience);
  if (durationMin < target) {
    const next = Math.min(target, durationMin + Math.max(2, Math.round(durationMin * 0.1)));
    return {
      kind: "duration",
      reasonCode: "duration",
      ...same,
      durationMin: next,
      reason: `Sube la duración a ${next} minutos (meta: ${target}). Solo cambiamos una variable a la vez.`,
    };
  }

  if (speedKmh < CARDIO_WALKING_SPEED_CAP_KMH) {
    const next = r1(Math.min(CARDIO_WALKING_SPEED_CAP_KMH, speedKmh + 0.3));
    return {
      kind: "speed",
      reasonCode: "speed",
      ...same,
      speedKmh: next,
      reason: `Duración objetivo alcanzada: sube la velocidad a ${next} km/h.`,
    };
  }

  if (inclinePct < CARDIO_MAX_INCLINE_PCT) {
    const next = Math.min(CARDIO_MAX_INCLINE_PCT, r1(inclinePct + 1));
    return {
      kind: "incline",
      reasonCode: "incline",
      ...same,
      inclinePct: next,
      reason: `Velocidad al tope de caminata: sube la inclinación a ${next} %.`,
    };
  }

  return {
    kind: "maintain",
    reasonCode: "maintain",
    ...same,
    reason: "Has llegado al tope de duración, velocidad e inclinación: mantén la sesión o cambia a otro tipo de cardio.",
  };
}
