/**
 * Daily "Recuperación" hint from watch data (pure). General guidance, never a diagnosis:
 * a short night or a resting heart rate clearly above the athlete's own recent average
 * suggests a lighter session (RPE −1). Without today's sleep or resting HR there is no hint.
 */
import { addDays } from "./dates";

/** Under 6 h of sleep. */
export const SHORT_SLEEP_MINUTES = 360;
/** Resting HR this many bpm above the 14-day average. */
export const RESTING_HR_RISE_BPM = 7;
export const BASELINE_DAYS = 14;
/** Fewer earlier values than this and there is no baseline to compare with. */
export const MIN_BASELINE_VALUES = 3;

export interface RecoveryInput {
  today: string;
  /** Daily metrics by date (any range; the rule picks today and the 14 days before). */
  days: { date: string; sleepMinutes: number | null; restingHr: number | null }[];
}

export interface RecoveryHint {
  status: "lighter" | "ready";
  title: string;
  message: string;
  /** Adjustment to the session's target RPE. */
  rpeAdjust: 0 | -1;
  reasons: string[];
  sleepMinutes: number | null;
  restingHr: number | null;
  /** Average resting HR of the previous 14 days (null with fewer than 3 values). */
  restingHrBaseline: number | null;
}

export function formatSleep(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function recoveryHint({ today, days }: RecoveryInput): RecoveryHint | null {
  const todayRow = days.find((d) => d.date === today);
  const sleepMinutes = todayRow?.sleepMinutes ?? null;
  const restingHr = todayRow?.restingHr ?? null;
  if (sleepMinutes === null && restingHr === null) return null;

  const from = addDays(today, -BASELINE_DAYS);
  const earlier = days
    .filter((d) => d.date >= from && d.date < today && d.restingHr !== null)
    .map((d) => d.restingHr as number);
  const restingHrBaseline =
    earlier.length >= MIN_BASELINE_VALUES ? Math.round((earlier.reduce((a, b) => a + b, 0) / earlier.length) * 10) / 10 : null;

  const reasons: string[] = [];
  if (sleepMinutes !== null && sleepMinutes < SHORT_SLEEP_MINUTES) {
    reasons.push(`Dormiste ${formatSleep(sleepMinutes)} (menos de 6 h).`);
  }
  if (restingHr !== null && restingHrBaseline !== null && restingHr - restingHrBaseline >= RESTING_HR_RISE_BPM) {
    reasons.push(
      `Tu pulso en reposo (${restingHr} lpm) está ${Math.round(restingHr - restingHrBaseline)} lpm por encima de tu media de 14 días.`,
    );
  }

  const base = { sleepMinutes, restingHr, restingHrBaseline, reasons };
  if (reasons.length > 0) {
    return {
      ...base,
      status: "lighter",
      title: "Mejor una sesión más suave",
      message: "Hoy baja un punto el esfuerzo (RPE −1) o acorta el entrenamiento. Si te encuentras mal, descansa.",
      rpeAdjust: -1,
    };
  }
  return {
    ...base,
    status: "ready",
    title: "Listo para entrenar",
    message: "Tu descanso y tu pulso en reposo están en tu rango habitual.",
    rpeAdjust: 0,
  };
}
