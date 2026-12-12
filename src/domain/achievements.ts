/**
 * Achievement detection. Pure: receives a snapshot of the athlete's state before
 * and after a workout and returns candidate achievements. Persistence is
 * idempotent by `code` (unique), so returning an already-unlocked code is harmless.
 */
import { epley1RM, round1 } from "./oneRepMax";
import { MUSCLE_GROUP_LABELS, type MuscleGroup } from "./types";
import { levelForXp, type SkillXp } from "./xp";
import { formatDecimal } from "@/lib/formatNumber";

export interface AchievementCandidate {
  code: string;
  title: string;
  description: string;
  xp: number;
  exerciseId: string | null;
}

export interface ExerciseRef {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
}

export interface LoggedStrength {
  exercise: ExerciseRef;
  sets: { weightKg: number; reps: number }[];
}

export interface LoggedCardio {
  exercise: ExerciseRef;
  durationMin: number;
  speedKmh: number;
}

/** Best marks recorded BEFORE the workout being evaluated. `null` = never done. */
export interface PreviousBests {
  maxWeightKg: number | null;
  maxE1rm: number | null;
  maxDurationMin: number | null;
  maxSpeedKmh: number | null;
}

export interface AchievementInput {
  strength: LoggedStrength[];
  cardio: LoggedCardio[];
  previousBests: Record<string, PreviousBests>;
  /** Total workouts including the one just logged. */
  totalWorkouts: number;
  /** Workouts in the ISO week of the logged workout, including it. */
  workoutsThisWeek: number;
  weekKey: string;
  skillXpBefore: SkillXp;
  skillXpAfter: SkillXp;
}

export const WORKOUT_MILESTONES = [1, 10, 25, 50, 100] as const;

const PR_PREFIXES = ["pr_weight:", "pr_e1rm:", "pr_cardio_duration:", "pr_cardio_speed:"];

/** True for personal-record achievements (used by the weekly "set a PR" mission). */
export function isPersonalRecordCode(code: string): boolean {
  return PR_PREFIXES.some((p) => code.startsWith(p));
}

/** Machine format for codes ("17.5"); `say` is the Spanish one for titles ("17,5"). */
const fmt = (n: number) => String(Number(n.toFixed(2)));
const say = (n: number) => formatDecimal(n);

function milestoneAchievement(n: number): AchievementCandidate {
  if (n === 1) {
    return {
      code: "workouts:1",
      title: "Primer entrenamiento",
      description: "Registraste tu primer entrenamiento. ¡El viaje empieza!",
      xp: 50,
      exerciseId: null,
    };
  }
  return {
    code: `workouts:${n}`,
    title: `${n} entrenamientos`,
    description: `Has completado ${n} entrenamientos. Constancia de campeón.`,
    xp: n * 8,
    exerciseId: null,
  };
}

const EMPTY_BESTS: PreviousBests = { maxWeightKg: null, maxE1rm: null, maxDurationMin: null, maxSpeedKmh: null };

/**
 * Rules:
 * - Workout milestones (1, 10, 25, 50, 100). `workouts:1` is the "first workout" achievement.
 * - Heaviest weight per exercise: awarded when the top weight beats the previous best
 *   (the first weighted log of an exercise sets a baseline record too).
 * - e1RM per exercise: awarded only when an earlier e1RM exists and is beaten
 *   (otherwise it would always duplicate the first weight record).
 * - Cardio longest duration (baseline on first log) and fastest speed (needs a previous mark).
 * - Skill level-ups: one per level crossed.
 * - 3 workouts within the same ISO week.
 */
export function detectAchievements(input: AchievementInput): AchievementCandidate[] {
  const result: AchievementCandidate[] = [];

  for (const n of WORKOUT_MILESTONES) {
    if (input.totalWorkouts >= n) result.push(milestoneAchievement(n));
  }

  // Strength records, grouped by exercise.
  const byExercise = new Map<string, LoggedStrength>();
  for (const entry of input.strength) {
    const existing = byExercise.get(entry.exercise.id);
    if (existing) existing.sets.push(...entry.sets);
    else byExercise.set(entry.exercise.id, { exercise: entry.exercise, sets: [...entry.sets] });
  }

  for (const { exercise, sets } of byExercise.values()) {
    const prev = input.previousBests[exercise.id] ?? EMPTY_BESTS;
    const top = sets.reduce((m, s) => Math.max(m, s.weightKg), 0);
    if (top > 0 && (prev.maxWeightKg === null || top > prev.maxWeightKg)) {
      result.push({
        code: `pr_weight:${exercise.id}:${fmt(top)}`,
        title: `Nuevo récord: ${say(top)} kg en ${exercise.name}`,
        description: `Tu peso más alto en ${exercise.name}.`,
        xp: 25,
        exerciseId: exercise.id,
      });
    }

    const e1rm = round1(sets.reduce((m, s) => Math.max(m, epley1RM(s.weightKg, s.reps)), 0));
    if (e1rm > 0 && prev.maxE1rm !== null && e1rm > round1(prev.maxE1rm)) {
      result.push({
        code: `pr_e1rm:${exercise.id}:${fmt(e1rm)}`,
        title: `Fuerza estimada récord en ${exercise.name}`,
        description: `Tu 1RM estimado sube a ${say(e1rm)} kg.`,
        xp: 20,
        exerciseId: exercise.id,
      });
    }
  }

  // Cardio records.
  for (const entry of input.cardio) {
    const prev = input.previousBests[entry.exercise.id] ?? EMPTY_BESTS;
    if (entry.durationMin > 0 && (prev.maxDurationMin === null || entry.durationMin > prev.maxDurationMin)) {
      result.push({
        code: `pr_cardio_duration:${entry.exercise.id}:${fmt(entry.durationMin)}`,
        title: `Récord de duración: ${say(entry.durationMin)} min en ${entry.exercise.name}`,
        description: `Tu sesión más larga de ${entry.exercise.name}.`,
        xp: 15,
        exerciseId: entry.exercise.id,
      });
    }
    if (entry.speedKmh > 0 && prev.maxSpeedKmh !== null && entry.speedKmh > prev.maxSpeedKmh) {
      result.push({
        code: `pr_cardio_speed:${entry.exercise.id}:${fmt(entry.speedKmh)}`,
        title: `Récord de velocidad: ${say(entry.speedKmh)} km/h en ${entry.exercise.name}`,
        description: `Tu velocidad más alta en ${entry.exercise.name}.`,
        xp: 15,
        exerciseId: entry.exercise.id,
      });
    }
  }

  // Skill level-ups.
  for (const muscle of Object.keys(input.skillXpAfter) as MuscleGroup[]) {
    const before = levelForXp(input.skillXpBefore[muscle] ?? 0);
    const after = levelForXp(input.skillXpAfter[muscle]);
    for (let level = before + 1; level <= after; level += 1) {
      result.push({
        code: `skill_level:${muscle}:${level}`,
        title: `${MUSCLE_GROUP_LABELS[muscle]} nivel ${level}`,
        description: `Tu habilidad de ${MUSCLE_GROUP_LABELS[muscle].toLowerCase()} subió a nivel ${level}.`,
        xp: 10 * level,
        exerciseId: null,
      });
    }
  }

  if (input.workoutsThisWeek >= 3) {
    result.push({
      code: `week_3:${input.weekKey}`,
      title: "Semana de hierro",
      description: "3 entrenamientos en la misma semana.",
      xp: 40,
      exerciseId: null,
    });
  }

  // De-duplicate by code (first occurrence wins).
  const seen = new Set<string>();
  return result.filter((a) => (seen.has(a.code) ? false : (seen.add(a.code), true)));
}
