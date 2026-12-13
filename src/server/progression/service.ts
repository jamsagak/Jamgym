import { and, inArray } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { exercises, type AthleteProfileRow, type ExerciseRow } from "@/db/schema";
import { bmi, needsConservativeStart } from "@/domain/bodyMetrics";
import {
  applyPhaseToCardio,
  applyPhaseToStrength,
  mesocycleAnchor,
  mesocyclePhase,
  starterWindow,
  type PhaseTarget,
  type StarterWindow,
} from "@/domain/periodization";
import {
  recommendCardio,
  recommendStrength,
  type CardioRecommendation,
  type StrengthRecommendation,
} from "@/domain/progression";
import { cardioTypeOf, type CardioType } from "@/domain/cardio";
import { isLoadlessExercise, isTimedExercise } from "@/domain/exerciseMetrics";
import { isBodyweightExercise } from "@/domain/training";
import type { Experience } from "@/domain/types";
import { ensureProfileRow } from "../athlete/repository";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { requireExercise } from "../exercises/service";
import { exerciseVisibleTo } from "../exercises/visibility";
import { getActiveRoutineRow, routineStartedOn } from "../routines/repository";
import {
  getCardioSessions,
  getCardioSessionsByExercise,
  getStrengthSessions,
  getStrengthSessionsByExercise,
  type CardioSessionDetail,
  type StrengthSessionDetail,
} from "../workouts/repository";

export interface RangeOverride {
  sets?: number;
  repMin?: number;
  repMax?: number;
}

export type Recommendation =
  | {
      type: "strength";
      exercise: Pick<ExerciseRow, "id" | "name" | "muscleGroup">;
      recommendation: StrengthRecommendation;
      /** The session the engine progressed from (planned deload-week sessions are skipped). */
      lastSession: StrengthSessionDetail | null;
      /** This week's mesocycle phase (effort target, deload adjustments). Null without an active routine. */
      phase: PhaseTarget | null;
      /** No extra load needed: a missing or zero weight reads "Peso corporal", never "0 kg". */
      bodyweight: boolean;
      /** Timed hold: reps are seconds. */
      timed: boolean;
    }
  | {
      type: "cardio";
      exercise: Pick<ExerciseRow, "id" | "name" | "muscleGroup">;
      recommendation: CardioRecommendation;
      lastSession: CardioSessionDetail | null;
      phase: PhaseTarget | null;
      /** Only the treadmill prescribes speed and incline; other types are time only (both 0). */
      cardioType: CardioType;
    };

/** What periodization needs: the active routine's cycle anchor and the athlete's experience. */
export interface CycleContext {
  /** Null without an active routine (no planned cycle). */
  anchorDate: string | null;
  experience: Experience;
  /** The routine's 2-week conservative start; null when the athlete does not need one. */
  starter?: StarterWindow | null;
}

/** Profile fields that decide whether a new routine starts conservatively. */
export type StarterProfile = Pick<
  AthleteProfileRow,
  "experience" | "birthYear" | "bodyweightKg" | "heightCm" | "activityLevel" | "injuries"
>;

/** The cycle context of a routine (anchor and start date) for this athlete. Pure. */
export function cycleContextOf(
  profile: StarterProfile,
  routine: { cycleAnchor: string; startedOn: string } | null,
  date: string = today(),
): CycleContext {
  if (!routine) return { anchorDate: null, experience: profile.experience, starter: null };
  const conservative = needsConservativeStart({
    age: profile.birthYear !== null ? Number(date.slice(0, 4)) - profile.birthYear : null,
    bmi: profile.bodyweightKg !== null && profile.heightCm !== null ? bmi(profile.bodyweightKg, profile.heightCm) : null,
    activity: profile.activityLevel,
    injuries: profile.injuries,
    experience: profile.experience,
  });
  return {
    anchorDate: routine.cycleAnchor,
    experience: profile.experience,
    starter: conservative ? starterWindow(routine.startedOn) : null,
  };
}

export async function getCycleContext(userId: string, db: DbExecutor = getDb()): Promise<CycleContext> {
  const [routine, profile] = await Promise.all([getActiveRoutineRow(db, userId), ensureProfileRow(db, userId)]);
  if (!routine) return cycleContextOf(profile, null);
  const startedOn = routineStartedOn(routine);
  return cycleContextOf(profile, {
    cycleAnchor: mesocycleAnchor({ cycleStartDate: routine.cycleStartDate, routineStartedOn: startedOn }),
    startedOn,
  });
}

export interface RecommendationOptions {
  /** Date whose mesocycle week applies (default: today). */
  date?: string;
  /** Pre-loaded cycle context (avoids re-reading it per exercise). */
  cycle?: CycleContext;
}

/**
 * Next prescription for an exercise: the progression engine's result with this week's
 * mesocycle phase applied on top. A routine can override the rep range / sets.
 * Sessions done during planned deload weeks are ignored (this routine's cycle, and sessions
 * marked as deload under a routine replaced since), so the lighter deload work never reads as
 * a stall and the week after a deload, or a new routine, resumes from pre-deload numbers.
 */
export async function getRecommendation(
  userId: string,
  exerciseId: string,
  override: RangeOverride = {},
  options: RecommendationOptions = {},
): Promise<Recommendation> {
  const db = getDb();
  const [exercise, cycle] = await Promise.all([
    requireExercise(userId, exerciseId),
    options.cycle ?? getCycleContext(userId, db),
  ]);
  const query = { skipDeloadWeeksOf: cycle.anchorDate, skipDeloadSessions: true };
  const sessions =
    exercise.type === "cardio"
      ? { cardio: await getCardioSessions(db, userId, exercise.id, CARDIO_SESSIONS, query), strength: [] }
      : { cardio: [], strength: await getStrengthSessions(db, userId, exercise.id, STRENGTH_SESSIONS, query) };
  return buildRecommendation(exercise, override, cycle, options.date ?? today(), sessions);
}

/** Sessions the engine progresses from. */
const STRENGTH_SESSIONS = 3;
const CARDIO_SESSIONS = 1;
/** Same id check as getExercise (exercises/service.ts). */
const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * getRecommendation for several exercises with a handful of queries in total instead of
 * three per exercise: the same results, in the order of `items`. Fails like
 * getRecommendation when an exercise does not exist or the user cannot see it.
 */
export async function getRecommendations(
  userId: string,
  items: { exerciseId: string; override?: RangeOverride }[],
  options: RecommendationOptions = {},
): Promise<Recommendation[]> {
  if (!items.length) return [];
  const db = getDb();
  const ids = [...new Set(items.map((i) => i.exerciseId))];
  const valid = ids.filter((id) => UUID_RE.test(id));
  const [rows, cycle] = await Promise.all([
    valid.length ? db.select().from(exercises).where(and(inArray(exercises.id, valid), exerciseVisibleTo(userId))) : Promise.resolve([]),
    options.cycle ?? getCycleContext(userId, db),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  // Same error as requireExercise.
  if (ids.some((id) => !byId.has(id))) throw new UserFacingError("No encontré ese ejercicio.");

  const query = { skipDeloadWeeksOf: cycle.anchorDate, skipDeloadSessions: true };
  const [cardio, strength] = await Promise.all([
    getCardioSessionsByExercise(db, userId, rows.filter((r) => r.type === "cardio").map((r) => r.id), CARDIO_SESSIONS, query),
    getStrengthSessionsByExercise(db, userId, rows.filter((r) => r.type !== "cardio").map((r) => r.id), STRENGTH_SESSIONS, query),
  ]);
  const date = options.date ?? today();
  return items.map(({ exerciseId, override }) =>
    buildRecommendation(byId.get(exerciseId)!, override ?? {}, cycle, date, {
      cardio: cardio.get(exerciseId) ?? [],
      strength: strength.get(exerciseId) ?? [],
    }),
  );
}

/** The engine's prescription with this week's phase applied, from already loaded sessions (pure). */
function buildRecommendation(
  exercise: ExerciseRow,
  override: RangeOverride,
  cycle: CycleContext,
  date: string,
  sessions: { cardio: CardioSessionDetail[]; strength: StrengthSessionDetail[] },
): Recommendation {
  const ref = { id: exercise.id, name: exercise.name, muscleGroup: exercise.muscleGroup };
  const phase = cycle.anchorDate
    ? mesocyclePhase({ anchorDate: cycle.anchorDate, date, experience: cycle.experience, starter: cycle.starter })
    : null;

  if (exercise.type === "cardio") {
    const last = sessions.cardio[0] ?? null;
    const cardioType = cardioTypeOf(exercise);
    const base = recommendCardio(last, cycle.experience, cardioType);
    const phased = phase ? applyPhaseToCardio(base, phase) : null;
    return {
      type: "cardio",
      exercise: ref,
      recommendation: phased?.recommendation ?? base,
      lastSession: last,
      phase: phased?.phase ?? null,
      cardioType,
    };
  }

  const timed = isTimedExercise(exercise);
  const base = recommendStrength(
    {
      repMin: override.repMin ?? exercise.repMin,
      repMax: override.repMax ?? exercise.repMax,
      targetSets: override.sets ?? exercise.targetSets,
      incrementKg: exercise.incrementKg,
      timed,
    },
    sessions.strength,
  );
  const phased = phase ? applyPhaseToStrength(base, phase, exercise.incrementKg) : null;
  return {
    type: "strength",
    exercise: ref,
    recommendation: phased?.recommendation ?? base,
    lastSession: sessions.strength[0] ?? null,
    phase: phased?.phase ?? null,
    bodyweight: isLoadlessExercise(exercise) || isBodyweightExercise(exercise),
    timed,
  };
}
