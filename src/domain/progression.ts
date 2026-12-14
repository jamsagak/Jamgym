/**
 * Progression engine. Pure functions that turn training history into the next
 * prescription. The AI coach is NOT allowed to invent numbers: every weight,
 * rep or cardio target it recommends comes from here.
 */
import type { CardioType } from "./cardio";
import { MAX_SET_WEIGHT_KG } from "./logRules";
import type { Experience } from "./types";
import { formatDecimal } from "@/lib/formatNumber";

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

/**
 * Heaviest prescribable load: the log ceiling (MAX_SET_WEIGHT_KG) rounded down to the
 * increment, so a prescription is never a weight the app then refuses to log.
 */
export function maxPrescribableKg(incrementKg: number): number {
  return floorToIncrement(MAX_SET_WEIGHT_KG, incrementKg);
}

/** `weightKg`, capped at the heaviest prescribable load. */
function capLoad(weightKg: number, incrementKg: number): number {
  return Math.min(weightKg, maxPrescribableKg(incrementKg));
}

// ---------------------------------------------------------------------------
// Strength: double progression
// ---------------------------------------------------------------------------

export interface StrengthConfig {
  repMin: number;
  repMax: number;
  targetSets: number;
  /** 0 = bodyweight work: it progresses by reps, then sets, never by weight. */
  incrementKg: number;
  /** Timed hold (plank): "reps" are seconds. */
  timed?: boolean;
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

export type StrengthReasonCode = "start" | "increase" | "deload" | "decrease" | "add_reps" | "add_set" | "harder_variant";

export interface StrengthRecommendation {
  kind: StrengthReasonCode;
  reasonCode: StrengthReasonCode;
  /**
   * `null` only for `start` of a loaded exercise: the athlete must find a working weight
   * first. Bodyweight exercises carry the load they were done with (0 = no extra weight).
   */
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
  return `${formatDecimal(value)} kg`;
}

/** "40 kg", or "peso corporal" when there is no load (never "0 kg"). */
function load(value: number): string {
  return value > 0 ? kg(value) : "peso corporal";
}

/** Extra sets a bodyweight exercise can earn above its target before it asks for a harder variant. */
export const BODYWEIGHT_EXTRA_SETS = 2;
/** Timed holds add seconds in steps of this size. */
const TIMED_STEP_S = 5;

/**
 * Double progression. `sessions` must be ordered newest first.
 *
 * 1. No history → `start`: find a weight that allows ~repMax reps with 2–3 reps in reserve.
 * 2. W = top weight of the last session; working sets = sets at W. If there are at least
 *    `targetSets` working sets, all reached `repMax`, and every RPE is null or ≤ 9 →
 *    `increase`: W + increment, target reps = repMin. Never above the log ceiling
 *    (maxPrescribableKg): already there, it holds W × repMax instead (`add_reps`).
 * 3. If the last 3 sessions all used the same W > 0 and reps at W did not increase → `deload`:
 *    W × 0.9 rounded DOWN to the increment, target repMax. Like with like: the newest and the
 *    oldest of the three are compared over the same number of sets (the first N of each), so a
 *    newest session with fewer sets is not read as a stall.
 * 4. If in each of the last 2 sessions the majority of working sets fell below repMin →
 *    `decrease` one increment (never below 0), target repMin.
 * 5. Otherwise → `add_reps`: keep W, target = min(repMax, best reps at W + 1).
 *
 * Exercises without a weight step (`incrementKg` 0) follow recommendBodyweight instead.
 * Timed holds (`timed`) count seconds and say so.
 */
export function recommendStrength(
  config: StrengthConfig,
  sessions: StrengthSession[],
): StrengthRecommendation {
  if (!(config.incrementKg > 0)) return recommendBodyweight(config, sessions);
  const { repMin, repMax, targetSets, incrementKg } = config;
  const unit = config.timed ? "segundos" : "repeticiones";
  const latest = sessions.find((s) => s.sets.length > 0);

  // Rule 1 — no history.
  if (!latest) {
    return {
      kind: "start",
      reasonCode: "start",
      weightKg: null,
      targetReps: repMax,
      sets: targetSets,
      reason: config.timed
        ? `Primera vez: busca un peso que te permita aguantar unos ${repMax} segundos con buena técnica.`
        : `Primera vez: busca un peso que te permita unas ${repMax} repeticiones dejando 2–3 en reserva.`,
    };
  }

  const history = sessions.filter((s) => s.sets.length > 0);
  const w = topWeight(latest);
  const working = workingSets(latest, w);

  // Rule 2 — all working sets hit the top of the range at a sustainable effort.
  const allAtTop = working.every((s) => s.reps >= repMax);
  const effortOk = working.every((s) => s.rpe === null || s.rpe <= 9);
  if (working.length >= targetSets && allAtTop && effortOk) {
    const next = capLoad(roundToIncrement(w + incrementKg, incrementKg), incrementKg);
    if (next <= w) {
      // Already at the heaviest load the app logs: hold it (the top of the range is the target).
      return {
        kind: "add_reps",
        reasonCode: "add_reps",
        // The logged weight itself (always loggable), not the step-rounded ceiling below it.
        weightKg: w,
        targetReps: repMax,
        sets: targetSets,
        reason: `Completaste ${working.length}×${repMax} con ${kg(w)}, el peso máximo que se puede registrar: mantén ${kg(w)} × ${repMax} ${unit}.`,
      };
    }
    return {
      kind: "increase",
      reasonCode: "increase",
      weightKg: next,
      targetReps: repMin,
      sets: targetSets,
      reason: `Completaste ${working.length}×${repMax} con ${load(w)}: sube a ${kg(next)} y vuelve a ${repMin} ${unit}.`,
    };
  }

  // Rule 3 — stalled for 3 sessions at the same weight (nothing to unload at bodyweight).
  const lastThree = history.slice(0, 3);
  if (w > 0 && lastThree.length === 3 && lastThree.every((s) => topWeight(s) === w)) {
    const newest = workingSets(lastThree[0]!, w);
    const oldest = workingSets(lastThree[2]!, w);
    const compared = Math.min(newest.length, oldest.length);
    const newestTotal = totalReps(newest.slice(0, compared));
    const oldestTotal = totalReps(oldest.slice(0, compared));
    if (compared > 0 && newestTotal <= oldestTotal) {
      const deload = floorToIncrement(w * 0.9, incrementKg);
      return {
        kind: "deload",
        reasonCode: "deload",
        weightKg: deload,
        targetReps: repMax,
        sets: targetSets,
        reason: `Tres sesiones estancado en ${kg(w)}: descarga a ${load(deload)} (~10 %) y apunta a ${repMax} ${unit} limpias.`,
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
  if (w > 0 && lastTwo.length === 2 && lastTwo.every(tooHeavy)) {
    const lower = Math.max(0, roundToIncrement(w - incrementKg, incrementKg));
    return {
      kind: "decrease",
      reasonCode: "decrease",
      weightKg: lower,
      targetReps: repMin,
      sets: targetSets,
      reason: `Dos sesiones por debajo de ${repMin} ${unit}: baja a ${load(lower)} y consolida la técnica.`,
    };
  }

  // Rule 5 — keep the weight, add a rep.
  const bestReps = working.reduce((max, s) => Math.max(max, s.reps), 0);
  const target = Math.min(repMax, bestReps + (config.timed ? TIMED_STEP_S : 1));
  const rounded = roundToIncrement(w, incrementKg);
  // Rounding up past the log maximum falls back to the logged weight itself.
  const kept = rounded > MAX_SET_WEIGHT_KG ? w : rounded;
  return {
    kind: "add_reps",
    reasonCode: "add_reps",
    weightKg: kept,
    targetReps: target,
    sets: targetSets,
    reason: `Mantén ${load(kept)} y busca ${target} ${unit} por serie antes de subir peso.`,
  };
}

/**
 * Bodyweight progression (no weight step): reps first, then sets. `sessions` newest first.
 * The load the athlete used (0, or a vest/backpack) is carried over, never changed.
 *
 * 1. No history → `start`: `targetSets` sets of ~repMin reps (seconds for holds).
 * 2. S = sets the athlete is at: the working sets of the last session, between `targetSets`
 *    and `targetSets + 2`. Every set reached `repMax` at RPE ≤ 9 →
 *    - below the set cap → `add_set`: S + 1 sets, reps spread so the volume does not drop;
 *    - at the cap → `harder_variant`: keep S × repMax or move to a harder variation.
 * 3. The majority of sets fell below repMin in each of the last 2 sessions → `decrease`:
 *    aim for repMin (or an easier variation).
 * 4. Otherwise → `add_reps`: best reps + 1 (+5 s for holds), capped at repMax.
 */
export function recommendBodyweight(config: StrengthConfig, sessions: StrengthSession[]): StrengthRecommendation {
  const { repMin, repMax, targetSets } = config;
  const timed = config.timed === true;
  const unit = timed ? "segundos" : "repeticiones";
  const short = timed ? " s" : "";
  const maxSets = targetSets + BODYWEIGHT_EXTRA_SETS;
  const history = sessions.filter((s) => s.sets.length > 0);
  const latest = history[0];

  if (!latest) {
    return {
      kind: "start",
      reasonCode: "start",
      weightKg: 0,
      targetReps: repMin,
      sets: targetSets,
      reason: timed
        ? `Primera vez: aguanta unos ${repMin} segundos por serie con buena técnica y ve sumando tiempo.`
        : `Primera vez: haz unas ${repMin} repeticiones por serie con buena técnica y ve sumando.`,
    };
  }

  const w = topWeight(latest);
  const working = workingSets(latest, w);
  const sets = Math.min(maxSets, Math.max(targetSets, working.length));
  const effortOk = working.every((s) => s.rpe === null || s.rpe <= 9);

  if (working.length >= sets && working.every((s) => s.reps >= repMax) && effortOk) {
    if (sets < maxSets) {
      const next = sets + 1;
      // Keep the volume: 3 × 20 becomes 4 × 15, never fewer total reps than before.
      const reps = Math.min(repMax, Math.max(repMin, Math.ceil((sets * repMax) / next)));
      return {
        kind: "add_set",
        reasonCode: "add_set",
        weightKg: w,
        targetReps: reps,
        sets: next,
        reason: `Completaste ${working.length}×${repMax}${short}: suma una serie (${next}) y apunta a ${reps} ${unit} por serie.`,
      };
    }
    return {
      kind: "harder_variant",
      reasonCode: "harder_variant",
      weightKg: w,
      targetReps: repMax,
      sets,
      reason: `Ya dominas ${sets}×${repMax}${short}: mantenlo o pasa a una variante más difícil.`,
    };
  }

  const tooHard = (session: StrengthSession) => {
    const done = workingSets(session, topWeight(session));
    return done.length > 0 && done.filter((s) => s.reps < repMin).length > done.length / 2;
  };
  if (history.length >= 2 && history.slice(0, 2).every(tooHard)) {
    return {
      kind: "decrease",
      reasonCode: "decrease",
      weightKg: w,
      targetReps: repMin,
      sets,
      reason: `Dos sesiones por debajo de ${repMin} ${unit}: apunta a ${repMin} con buena técnica y, si no llegas, usa una variante más fácil.`,
    };
  }

  const bestReps = working.reduce((max, s) => Math.max(max, s.reps), 0);
  const target = Math.min(repMax, Math.max(repMin, bestReps + (timed ? TIMED_STEP_S : 1)));
  return {
    kind: "add_reps",
    reasonCode: "add_reps",
    weightKg: w,
    targetReps: target,
    sets,
    reason: `Busca ${target} ${unit} en cada una de tus ${sets} series antes de sumar otra serie.`,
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
 * Cardio progression (one variable at a time, ~10 % rule). Only the treadmill (`type`
 * "treadmill", the default) has speed and incline to prescribe; every other machine or activity
 * goes to recommendTimedCardio and progresses by time alone.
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
  type: CardioType = "treadmill",
): CardioRecommendation {
  if (type !== "treadmill") return recommendTimedCardio(last, experience, type);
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
      reason: `Duración objetivo alcanzada: sube la velocidad a ${formatDecimal(next)} km/h.`,
    };
  }

  if (inclinePct < CARDIO_MAX_INCLINE_PCT) {
    const next = Math.min(CARDIO_MAX_INCLINE_PCT, r1(inclinePct + 1));
    return {
      kind: "incline",
      reasonCode: "incline",
      ...same,
      inclinePct: next,
      reason: `Velocidad al tope de caminata: sube la inclinación a ${formatDecimal(next)} %.`,
    };
  }

  return {
    kind: "maintain",
    reasonCode: "maintain",
    ...same,
    reason: "Has llegado al tope de duración, velocidad e inclinación: mantén la sesión o cambia a otro tipo de cardio.",
  };
}

/** Start and goal durations (minutes) of time-only cardio: short, intense activities aim lower. */
export const TIMED_CARDIO_MINUTES: Record<Exclude<CardioType, "treadmill">, { start: number; beginner: number; trained: number }> = {
  bike: { start: 10, beginner: 30, trained: 45 },
  elliptical: { start: 10, beginner: 30, trained: 45 },
  rower: { start: 8, beginner: 20, trained: 30 },
  stairs: { start: 8, beginner: 20, trained: 30 },
  rope: { start: 3, beginner: 10, trained: 15 },
  other: { start: 10, beginner: 30, trained: 45 },
};

/** How to make a time-only session harder once the duration goal is reached. */
const TIMED_CARDIO_NEXT_STEP: Record<Exclude<CardioType, "treadmill">, string> = {
  bike: "sube un nivel de resistencia",
  elliptical: "sube un nivel de resistencia",
  rower: "rema a un ritmo un poco más alto",
  stairs: "sube un nivel de velocidad",
  rope: "salta a un ritmo un poco más rápido",
  other: "sube un poco el ritmo",
};

/**
 * Time-only cardio (bike, elliptical, rower, rope, stairs, other): the app prescribes minutes
 * and never a speed or incline (both 0). Same effort rules as the treadmill:
 *
 * - No history → the activity's start duration at a comfortable pace.
 * - Last RPE ≥ 9 → 10 % shorter; RPE 8 → repeat.
 * - Below the goal duration → + max(step, ~10 %) minutes, capped at the goal (step: 1 min for rope, else 2).
 * - At the goal → maintain the time and raise resistance / pace when it feels comfortable.
 */
export function recommendTimedCardio(
  last: CardioSession | null,
  experience: Experience,
  type: Exclude<CardioType, "treadmill">,
): CardioRecommendation {
  const minutes = TIMED_CARDIO_MINUTES[type];
  const target = experience === "beginner" ? minutes.beginner : minutes.trained;
  const step = type === "rope" ? 1 : 2;
  const untracked = { speedKmh: 0, inclinePct: 0 };

  if (!last) {
    return {
      kind: "start",
      reasonCode: "start",
      durationMin: minutes.start,
      ...untracked,
      reason: `Primera sesión: ${minutes.start} minutos a ritmo cómodo, que puedas hablar mientras lo haces.`,
    };
  }

  const { durationMin, rpe } = last;
  if (rpe !== null && rpe >= 9) {
    const reduced = Math.max(Math.min(minutes.start, 5), Math.round(durationMin * 0.9));
    return {
      kind: "reduce",
      reasonCode: "reduce",
      durationMin: reduced,
      ...untracked,
      reason: `La última sesión fue muy dura (RPE ${rpe}): baja a ${reduced} minutos al mismo ritmo.`,
    };
  }
  if (rpe !== null && rpe >= 8) {
    return {
      kind: "repeat",
      reasonCode: "repeat",
      durationMin,
      ...untracked,
      reason: `RPE ${rpe}: repite ${durationMin} minutos hasta que se sienta más cómodo.`,
    };
  }
  if (durationMin < target) {
    const next = Math.min(target, durationMin + Math.max(step, Math.round(durationMin * 0.1)));
    return {
      kind: "duration",
      reasonCode: "duration",
      durationMin: next,
      ...untracked,
      reason: `Sube la duración a ${next} minutos (meta: ${target}).`,
    };
  }
  return {
    kind: "maintain",
    reasonCode: "maintain",
    durationMin,
    ...untracked,
    reason: `Llegaste a tu meta de ${target} minutos: mantenla y ${TIMED_CARDIO_NEXT_STEP[type]} cuando te resulte cómodo.`,
  };
}
