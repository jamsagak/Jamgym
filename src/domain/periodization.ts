/**
 * Planned periodization: repeating 4-week mesocycles. Pure functions.
 *
 * Why: double progression alone keeps pushing until the athlete stalls and only then
 * deloads (reactively). Serious programs plan the fatigue instead: three weeks of
 * rising effort (Inicio → Carga → Pico) accumulate a training stimulus together with
 * fatigue, and a planned lighter week (Descarga) lets the fatigue dissipate while the
 * adaptations stay ("fitness–fatigue" model). The next cycle starts fresh and, because
 * the double-progression engine keeps the weights earned before the deload, it starts
 * from higher numbers than the previous one.
 *
 * - Week 1 "Inicio": base volume, effort RPE 6–7 (3–4 reps in reserve).
 * - Week 2 "Carga": same volume, RPE 7–8.
 * - Week 3 "Pico": the hardest week. Beginners RPE 8 (never to failure), intermediate
 *   8–9, advanced 9–10.
 * - Week 4 "Descarga": ~40 % fewer sets (at least 2, or 1 if the exercise has a single
 *   set), ~10 % less load rounded to the increment, RPE 5–6; cardio ~30 % shorter.
 *
 * Conservative start: when the athlete needs it (beginners, sedentary, safety flags), the first
 * STARTER_DAYS (2 weeks) after a new routine starts are capped at RPE 6–7. It ends on its own:
 * from day 15 the cycle's normal effort applies.
 *
 * Anchor: cycles start on a Monday. A routine started Monday–Thursday anchors to the
 * Monday of that week (week 1 already counts). Started Friday–Sunday, the few days left
 * are not a training week: the anchor is the next Monday and those days are "Semana 0 ·
 * Adaptación", trained with the Inicio rules.
 */
import { addDays, isoDayOfWeek, isoWeekRange } from "./dates";
import { roundToIncrement, type CardioRecommendation, type StrengthRecommendation } from "./progression";
import type { Experience } from "./types";
import { formatDecimal } from "@/lib/formatNumber";

export const CYCLE_WEEKS = 4;
/** 0-based week index of the deload inside a cycle (week 4). */
export const DELOAD_WEEK_INDEX = 3;

export const DELOAD_SETS_FACTOR = 0.6;
export const DELOAD_LOAD_FACTOR = 0.9;
export const DELOAD_CARDIO_FACTOR = 0.7;

/** Length of the conservative start of a new routine, in days (2 weeks). */
export const STARTER_DAYS = 14;
const STARTER_RPE: EffortRange = { min: 6, max: 7 };
const STARTER_EXPLANATION =
  "Primeras 2 semanas de tu rutina: esfuerzo moderado (te quedan 3–4 repeticiones) para que tu cuerpo se adapte. Después sigue el ciclo normal.";
const STARTER_NOTE = "Primeras 2 semanas de tu rutina: termina cada serie con 3–4 repeticiones en reserva. Después subimos el esfuerzo.";

/** The conservative start of a routine: from its first day (inclusive) to `until` (exclusive). */
export interface StarterWindow {
  from: string;
  until: string;
}

/** The 2-week conservative start of a routine that started on `routineStartedOn`. */
export function starterWindow(routineStartedOn: string): StarterWindow {
  return { from: routineStartedOn, until: addDays(routineStartedOn, STARTER_DAYS) };
}

export type MesocyclePhaseKey = "adaptation" | "base" | "load" | "peak" | "deload";

export interface EffortRange {
  min: number;
  max: number;
}

export interface MesocycleWeek {
  /** 1–4 inside the cycle; 0 for the adaptation week. */
  weekInCycle: number;
  phase: MesocyclePhaseKey;
  /** "Inicio", "Carga", "Pico", "Descarga" or "Adaptación". */
  label: string;
  rpeRange: EffortRange;
  /** Reps in reserve (10 − RPE). */
  rirRange: EffortRange;
  setsFactor: number;
  loadFactor: number;
  cardioDurationFactor: number;
  explanation: string;
}

export interface MesocyclePhase extends MesocycleWeek {
  /** 1, 2, 3…; 0 during the adaptation days before the first cycle. */
  cycle: number;
  /** Inside the 2-week conservative start of the routine (effort capped at RPE 6–7). */
  starter: boolean;
  /** "Ciclo 1 · Semana 2 — Carga" or "Semana 0 · Adaptación". */
  title: string;
  anchorDate: string;
  /** Monday–Sunday of the training week that contains `date`. */
  weekStart: string;
  weekEnd: string;
  /** First day of the next phase (the next Monday, or the anchor during adaptation). */
  nextPhaseDate: string;
  nextPhaseLabel: string;
}

const PHASE_LABELS: Record<MesocyclePhaseKey, string> = {
  adaptation: "Adaptación",
  base: "Inicio",
  load: "Carga",
  peak: "Pico",
  deload: "Descarga",
};

const CYCLE_PHASES: readonly MesocyclePhaseKey[] = ["base", "load", "peak", "deload"];

function peakRpe(experience: Experience): EffortRange {
  if (experience === "beginner") return { min: 8, max: 8 };
  if (experience === "intermediate") return { min: 8, max: 9 };
  return { min: 9, max: 10 };
}

function rpeFor(phase: MesocyclePhaseKey, experience: Experience): EffortRange {
  switch (phase) {
    case "adaptation":
    case "base":
      return { min: 6, max: 7 };
    case "load":
      return { min: 7, max: 8 };
    case "peak":
      return peakRpe(experience);
    case "deload":
      return { min: 5, max: 6 };
  }
}

/** "7–8" or "8". */
export function formatRange(r: EffortRange): string {
  return r.min === r.max ? String(r.min) : `${r.min}–${r.max}`;
}

function explanationFor(phase: MesocyclePhaseKey, experience: Experience): string {
  switch (phase) {
    case "adaptation":
      return "Días de adaptación antes de tu primer ciclo, que empieza el lunes: entrena con margen y afianza la técnica.";
    case "base":
      return "Semana base: volumen normal con margen. Afianza la técnica y termina cada serie con 3–4 repeticiones en reserva.";
    case "load":
      return "Mismas series, más cerca del límite: el esfuerzo sube para seguir progresando.";
    case "peak":
      if (experience === "beginner") return "La semana más exigente: esfuerzo alto, pero sin llegar nunca al fallo.";
      if (experience === "intermediate") return "La semana más exigente: deja solo 1–2 repeticiones en reserva, con buena técnica.";
      return "La semana más exigente: puedes acercarte al fallo en las últimas series, sin perder la técnica.";
    case "deload":
      return "Semana de descarga: ~40 % menos series y ~10 % menos peso para que el cuerpo asimile el trabajo y empieces el siguiente ciclo descansado.";
  }
}

function weekOf(phase: MesocyclePhaseKey, weekInCycle: number, experience: Experience): MesocycleWeek {
  const rpeRange = rpeFor(phase, experience);
  const deload = phase === "deload";
  return {
    weekInCycle,
    phase,
    label: PHASE_LABELS[phase],
    rpeRange,
    rirRange: { min: 10 - rpeRange.max, max: 10 - rpeRange.min },
    setsFactor: deload ? DELOAD_SETS_FACTOR : 1,
    loadFactor: deload ? DELOAD_LOAD_FACTOR : 1,
    cardioDurationFactor: deload ? DELOAD_CARDIO_FACTOR : 1,
    explanation: explanationFor(phase, experience),
  };
}

/** The four weeks of a cycle for this experience level (for the "Ver plan" sheet). */
export function mesocyclePlan(experience: Experience): MesocycleWeek[] {
  return CYCLE_PHASES.map((phase, i) => weekOf(phase, i + 1, experience));
}

/**
 * Cycle anchor (always a Monday). An explicit cycle start (set when the cycle is
 * restarted) wins; otherwise it derives from the routine's start date: Monday of
 * that week, or the next Monday when the routine started Friday–Sunday.
 */
export function mesocycleAnchor({ cycleStartDate, routineStartedOn }: { cycleStartDate?: string | null; routineStartedOn: string }): string {
  if (cycleStartDate) return isoWeekRange(cycleStartDate).start;
  const monday = isoWeekRange(routineStartedOn).start;
  return isoDayOfWeek(routineStartedOn) >= 5 ? addDays(monday, 7) : monday;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Phase of the training week that contains `date`. Dates inside `starter` (see starterWindow)
 * are in the conservative start: effort capped at RPE 6–7 (deload weeks keep their lighter target).
 */
export function mesocyclePhase(input: {
  anchorDate: string;
  date: string;
  experience: Experience;
  starter?: StarterWindow | null;
}): MesocyclePhase {
  const phase = cyclePhase(input);
  const { starter, date } = input;
  if (!starter || date < starter.from || date >= starter.until || phase.phase === "deload") return phase;
  const rpeRange = { min: Math.min(phase.rpeRange.min, STARTER_RPE.min), max: Math.min(phase.rpeRange.max, STARTER_RPE.max) };
  return {
    ...phase,
    starter: true,
    rpeRange,
    rirRange: { min: 10 - rpeRange.max, max: 10 - rpeRange.min },
    explanation: STARTER_EXPLANATION,
  };
}

function cyclePhase({ anchorDate, date, experience }: { anchorDate: string; date: string; experience: Experience }): MesocyclePhase {
  const { start, end } = isoWeekRange(date);
  const days = daysBetween(anchorDate, date);

  if (days < 0) {
    const week = weekOf("adaptation", 0, experience);
    return {
      ...week,
      cycle: 0,
      starter: false,
      title: "Semana 0 · Adaptación",
      anchorDate,
      weekStart: start,
      weekEnd: end,
      nextPhaseDate: anchorDate,
      nextPhaseLabel: PHASE_LABELS.base,
    };
  }

  const weeks = Math.floor(days / 7);
  const index = weeks % CYCLE_WEEKS;
  const cycle = Math.floor(weeks / CYCLE_WEEKS) + 1;
  const phase = CYCLE_PHASES[index]!;
  const week = weekOf(phase, index + 1, experience);
  return {
    ...week,
    cycle,
    starter: false,
    title: `Ciclo ${cycle} · Semana ${index + 1} — ${week.label}`,
    anchorDate,
    weekStart: start,
    weekEnd: end,
    nextPhaseDate: addDays(start, 7),
    nextPhaseLabel: PHASE_LABELS[CYCLE_PHASES[(index + 1) % CYCLE_WEEKS]!],
  };
}

/** True when `date` falls in a planned deload week of the cycle anchored at `anchorDate`. */
export function isDeloadDate(anchorDate: string, date: string): boolean {
  const days = daysBetween(anchorDate, date);
  return days >= 0 && Math.floor(days / 7) % CYCLE_WEEKS === DELOAD_WEEK_INDEX;
}

/** Monday of the week containing `date`: the anchor of a restarted cycle. */
export function restartedCycleAnchor(date: string): string {
  return isoWeekRange(date).start;
}

/** "7–8 → te quedan 2–3 repeticiones". */
export function effortDetail(phase: Pick<MesocycleWeek, "rpeRange" | "rirRange">): string {
  const rir = phase.rirRange;
  const single = rir.min === rir.max && rir.max === 1;
  return `${formatRange(phase.rpeRange)} → te ${single ? "queda" : "quedan"} ${formatRange(rir)} ${single ? "repetición" : "repeticiones"}`;
}

/** "esfuerzo 7–8 → te quedan 2–3 repeticiones". */
export function effortText(phase: Pick<MesocycleWeek, "rpeRange" | "rirRange">): string {
  return `esfuerzo ${effortDetail(phase)}`;
}

// ---------------------------------------------------------------------------
// Applying the phase on top of the progression engine
// ---------------------------------------------------------------------------

export interface PhaseTarget {
  phase: MesocyclePhaseKey;
  label: string;
  title: string;
  rpeRange: EffortRange;
  rirRange: EffortRange;
  /** "Esta semana: esfuerzo 7–8 → te quedan 2–3 repeticiones". */
  effort: string;
  deload: boolean;
  /** Deload weeks and the conservative start: why the prescription is lighter. Null otherwise. */
  note: string | null;
}

const DELOAD_NOTE =
  "Semana de descarga: hoy toca más ligero a propósito. Menos series, menos peso y cardio más corto para recuperarte y empezar el siguiente ciclo más fuerte.";

/** The week's effort target (and, in deload weeks or the conservative start, why it is lighter). */
export function phaseTarget(phase: MesocyclePhase): PhaseTarget {
  return {
    phase: phase.phase,
    label: phase.label,
    title: phase.title,
    rpeRange: phase.rpeRange,
    rirRange: phase.rirRange,
    effort: `Esta semana: ${effortText(phase)}`,
    deload: phase.phase === "deload",
    note: phase.phase === "deload" ? DELOAD_NOTE : phase.starter ? STARTER_NOTE : null,
  };
}

/** Deload set count: ~40 % fewer, at least 2 (or 1 when the exercise has a single set). */
export function deloadSets(sets: number): number {
  return Math.max(Math.min(2, sets), Math.round(sets * DELOAD_SETS_FACTOR));
}

/** Deload load: ~10 % lighter rounded to the increment (unchanged if 10 % is under half an increment). */
export function deloadWeight(weightKg: number, incrementKg: number): number {
  return Math.max(0, roundToIncrement(weightKg * DELOAD_LOAD_FACTOR, incrementKg));
}

const kg = (n: number) => `${formatDecimal(n)} kg`;

export interface PhasedStrength {
  recommendation: StrengthRecommendation;
  phase: PhaseTarget;
}

/**
 * Applies the week's phase to a double-progression result. Non-deload weeks keep the
 * engine's numbers and only attach the effort target. Deload weeks cut sets and load;
 * if the engine already prescribed a (reactive) deload, the load is not cut twice.
 */
export function applyPhaseToStrength(rec: StrengthRecommendation, phase: MesocyclePhase, incrementKg: number): PhasedStrength {
  if (phase.phase !== "deload") return { recommendation: rec, phase: phaseTarget(phase) };

  const sets = deloadSets(rec.sets);
  const weightKg =
    rec.weightKg === null || rec.weightKg <= 0 || rec.kind === "deload" ? rec.weightKg : deloadWeight(rec.weightKg, incrementKg);
  const effort = formatRange(phase.rpeRange);
  const load =
    weightKg !== null && rec.weightKg !== null && weightKg < rec.weightKg
      ? ` con ${kg(weightKg)} en lugar de ${kg(rec.weightKg)}`
      : weightKg !== null && weightKg > 0
        ? ` con el mismo peso (${kg(weightKg)})`
        : "";
  const reason =
    rec.kind === "start"
      ? `${rec.reason} Semana de descarga: ${sets} series en lugar de ${rec.sets}, a esfuerzo ${effort}.`
      : `Semana de descarga: ${sets} series en lugar de ${rec.sets}${load}, a esfuerzo ${effort}. La próxima semana retomas tu progresión donde la dejaste.`;
  return {
    recommendation: { ...rec, sets, weightKg, reason },
    phase: phaseTarget(phase),
  };
}

export interface PhasedCardio {
  recommendation: CardioRecommendation;
  phase: PhaseTarget;
}

/** Deload weeks shorten cardio ~30 % (speed and incline unchanged); other phases leave it as is. */
export function applyPhaseToCardio(rec: CardioRecommendation, phase: MesocyclePhase): PhasedCardio {
  if (phase.phase !== "deload") return { recommendation: rec, phase: phaseTarget(phase) };
  const durationMin = Math.max(5, Math.round(rec.durationMin * DELOAD_CARDIO_FACTOR));
  return {
    recommendation: {
      ...rec,
      durationMin,
      reason: `Semana de descarga: ${durationMin} minutos en lugar de ${rec.durationMin}, a ritmo cómodo. La próxima semana retomas tu progresión.`,
    },
    phase: phaseTarget(phase),
  };
}
