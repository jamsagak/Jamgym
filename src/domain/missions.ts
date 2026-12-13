/**
 * Weekly missions, computed from the current ISO week (nothing is stored except
 * the achievement granted when a mission is completed: `mission:<isoWeek>:<id>`).
 */
import type { AchievementCandidate } from "./achievements";
import { MIN_CARDIO_MINUTES } from "./logRules";
import { TRAIN_TOGETHER_MISSION_XP } from "./together";

export type MissionId = "train_days" | "set_pr" | "cardio_sessions" | "routine_today" | "steps" | "train_together";

/** Steps mission: STEPS_GOAL+ steps on STEPS_DAYS_TARGET days of the week. */
export const STEPS_GOAL = 7000;
export const STEPS_DAYS_TARGET = 4;

export interface Mission {
  id: MissionId;
  title: string;
  description: string;
  progress: number;
  target: number;
  completed: boolean;
  xp: number;
}

export interface MissionInput {
  /** Planned training days per week from the athlete profile (defaults to 3). */
  daysPerWeek: number | null;
  /** Distinct dates trained during the ISO week. */
  trainedDates: string[];
  /** Personal-record achievements unlocked during the ISO week. */
  prsThisWeek: number;
  /** Days of the ISO week with a cardio log of at least MIN_CARDIO_MINUTES. */
  cardioSessionsThisWeek: number;
  /** Exercise ids planned for today in the active routine (empty → mission not shown). */
  todayRoutineExerciseIds: string[];
  /** Exercise ids logged today. */
  todayLoggedExerciseIds: string[];
  /**
   * Steps per day of the ISO week (watch data). Null/omitted when the athlete has no steps
   * data: the mission is only shown to people who sync steps.
   */
  stepsThisWeek?: number[] | null;
  /** Duo bonuses (`duo:<date>`) earned during the ISO week. Defaults to 0. */
  duoSessionsThisWeek?: number;
  /**
   * The athlete is a party to an accepted training invite this ISO week. Defaults to false:
   * the train-together mission is only shown to people with a session agreed.
   */
  hasSessionThisWeek?: boolean;
}

function mission(
  id: MissionId,
  title: string,
  description: string,
  progress: number,
  target: number,
  xp: number,
): Mission {
  const capped = Math.min(progress, target);
  return { id, title, description, progress: capped, target, completed: capped >= target, xp };
}

export function computeWeeklyMissions(input: MissionInput): Mission[] {
  const days = Math.max(1, input.daysPerWeek ?? 3);
  const missions: Mission[] = [
    mission(
      "train_days",
      `Entrena ${days} días`,
      `Cumple tu plan de ${days} días de entrenamiento esta semana.`,
      new Set(input.trainedDates).size,
      days,
      60,
    ),
    mission("set_pr", "Bate 1 récord", "Consigue al menos un récord personal esta semana.", input.prsThisWeek, 1, 30),
    mission(
      "cardio_sessions",
      "2 sesiones de cardio",
      `Haz cardio (${MIN_CARDIO_MINUTES} min o más) dos días de esta semana.`,
      input.cardioSessionsThisWeek,
      2,
      30,
    ),
  ];

  const planned = [...new Set(input.todayRoutineExerciseIds)];
  if (planned.length > 0) {
    const logged = new Set(input.todayLoggedExerciseIds);
    missions.push(
      mission(
        "routine_today",
        "Completa la rutina de hoy",
        "Registra todos los ejercicios del día de tu rutina.",
        planned.filter((id) => logged.has(id)).length,
        planned.length,
        40,
      ),
    );
  }

  if (input.stepsThisWeek) {
    missions.push(
      mission(
        "steps",
        "7.000 pasos 4 días",
        "Camina al menos 7.000 pasos en 4 días de esta semana (datos del reloj).",
        input.stepsThisWeek.filter((n) => n >= STEPS_GOAL).length,
        STEPS_DAYS_TARGET,
        30,
      ),
    );
  }

  if (input.hasSessionThisWeek) {
    missions.push(
      mission(
        "train_together",
        "Entrena con un amigo",
        "Registra un entreno el día que acordaste entrenar con un amigo.",
        input.duoSessionsThisWeek ?? 0,
        1,
        TRAIN_TOGETHER_MISSION_XP,
      ),
    );
  }
  return missions;
}

/** Achievements for every completed mission (idempotent per ISO week and mission id). */
export function missionAchievements(weekKey: string, missions: Mission[]): AchievementCandidate[] {
  return missions
    .filter((m) => m.completed)
    .map((m) => ({
      code: `mission:${weekKey}:${m.id}`,
      title: `Misión cumplida: ${m.title}`,
      description: m.description,
      xp: m.xp,
      exerciseId: null,
    }));
}
