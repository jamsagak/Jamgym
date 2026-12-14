/**
 * Coach tools: thin wrappers over the application services. They never touch the
 * database directly, so the coach and the manual UI share exactly the same rules.
 */
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { getAthleteSummary, updateProfile } from "@/server/athlete/service";
import { logBodyWeight } from "@/server/body/service";
import { hasGuideContent } from "@/domain/exerciseGuide";
import { toToolErrorMessage } from "@/server/errors";
import { findExerciseGuides } from "@/server/exercises/guideCatalog";
import {
  createExercise,
  findExercises,
  getExerciseGuide,
  listExercises,
  updateExerciseGuide,
} from "@/server/exercises/service";
import type { UnlockedAchievement } from "@/server/gamification/service";
import { getRecommendation } from "@/server/progression/service";
import { createRoutine, editRoutineDay, getActiveRoutine, restartCycle } from "@/server/routines/service";
import {
  createExerciseSchema,
  createRoutineSchema,
  editRoutineSchema,
  logBodyWeightSchema,
  logWorkoutSchema,
  updateExerciseGuideSchema,
  updateProfileSchema,
} from "@/server/schemas";
import { deleteLastWorkout, getExerciseHistory, logWorkout } from "@/server/workouts/service";

/**
 * One coach turn: who is talking (from the verified session, never from the model or
 * the client) and the side effects the UI needs (e.g. achievement badges).
 */
export interface CoachTurnContext {
  userId: string;
  /** Admins may also edit guides of the shared exercise library. */
  isAdmin: boolean;
  unlocked: UnlockedAchievement[];
  /**
   * Names of the data-changing tools that ran in this turn, in order. A failed turn that
   * ran one is never retried automatically on another model (it would log twice).
   */
  mutations: string[];
}

/** Tools that change the athlete's data (or the shared library), as opposed to read-only ones. */
export const MUTATING_COACH_TOOLS: ReadonlySet<string> = new Set([
  "create_exercise",
  "update_exercise_guide",
  "log_workout",
  "update_athlete_profile",
  "create_routine",
  "delete_last_log",
  "restart_mesocycle",
  "edit_routine",
  "log_body_weight",
]);

async function respond(fn: () => Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await fn());
  } catch (error) {
    return JSON.stringify({ error: toToolErrorMessage(error) });
  }
}

const exerciseView = (e: {
  id: string;
  name: string;
  type: string;
  muscleGroup: string;
  equipment: string;
  repMin: number;
  repMax: number;
  guideImages: string[] | null;
  instructions: string[] | null;
}) => ({
  id: e.id,
  name: e.name,
  type: e.type,
  muscleGroup: e.muscleGroup,
  equipment: e.equipment,
  repRange: `${e.repMin}-${e.repMax}`,
  hasGuide: hasGuideContent(e),
});

/**
 * Tools are created per request: every one is bound to the turn's user, so the model
 * can never read or change another user's data. Order is fixed (prompt caching).
 */
export function createCoachTools(ctx: CoachTurnContext) {
  const { userId } = ctx;
  /** Records the side effect before running it (also when the service then fails: stay conservative). */
  const mutating = (name: string, fn: () => Promise<unknown>) => {
    ctx.mutations.push(name);
    return respond(fn);
  };
  return [
    betaZodTool({
      name: "get_athlete_summary",
      description:
        "Get the athlete's profile (incl. onboarding answers: goals = every chosen goal and goal = the primary goal derived from them, age data, sex, height, body fat, target weight, activity level, motivations, focusAreas, trainingDays, sessionMinutes, equipment list + derived equipmentAccess, injuries), coach_notes, computed training guidelines (goals: primary + secondary goals, calories, protein/fat/carb macros, water, split, sets, rep ranges, rest between sets, cardio, weightGoal timeline, weightRecommendation (healthy weight range, body-fat range, first milestone), safety flags, missing fields), skill levels, recent personal records, this week's missions, active routine, the current training streak (consecutive scheduled routine days completed), the last session (exercises, sets, volume, XP, achievements, the athlete's note), the current mesocycle week (phase Inicio/Carga/Pico/Descarga or Adaptación, cycle, weekInCycle, target rpeRange/rirRange, effort, explanation, nextPhaseDate, nextPhaseLabel), body (weightTrend: latest weigh-in and 7/30-day change; last7Days of steps, sleepMinutes, restingHr, activeMinutes from the watch, null = no data; recovery: today's hint from sleep/resting HR or null), attendance (gym visits from the door check-ins, or null when not linked to the gym: visitsThisMonth, visitsThisWeek, totalVisits, weeklyGoal = visits per week the athlete chose, streakWeeks = consecutive weeks meeting that goal, a different streak from the training one, bestStreakWeeks, jokerAvailable = one missed week per month does not break it) and today's date. Call this at the start of every conversation and whenever you need fresh context.",
      inputSchema: z.object({}),
      run: () => respond(() => getAthleteSummary(userId)),
    }),
    betaZodTool({
      name: "list_exercises",
      description: "List all available exercises (id, name, type, muscle group). Call when you need to browse the catalog or build a routine.",
      inputSchema: z.object({}),
      run: () => respond(async () => (await listExercises(userId)).map(exerciseView)),
    }),
    betaZodTool({
      name: "find_exercise",
      description:
        "Fuzzy, accent-insensitive search of exercises by name. Call this to resolve every exercise the athlete mentions before logging or recommending, and before creating any exercise (the library already covers most gym exercises with full guides). Returns up to 5 matches, best first (empty if none).",
      inputSchema: z.object({ query: z.string().min(1).describe("Exercise name as the athlete said it, e.g. 'press banca'") }),
      run: ({ query }) => respond(async () => (await findExercises(userId, query)).map(exerciseView)),
    }),
    betaZodTool({
      name: "create_exercise",
      description:
        "Create a new exercise only when find_exercise (also tried with a synonym) has no suitable match. Before calling it, search illustrations with find_exercise_guide and include the guide: guideRef and guideImages from the best candidate (omit both if none fits or the catalog is unavailable; the app then tries to attach a matching illustration itself) plus instructions, tips and commonMistakes you write in Spanish. If an exercise with the same name exists it is returned unchanged instead (alreadyExisted = true); use update_exercise_guide to add its guide.",
      inputSchema: createExerciseSchema,
      run: (input) =>
        mutating("create_exercise", async () => {
          const { exercise, alreadyExisted } = await createExercise(userId, input, "ai");
          return { exercise: exerciseView(exercise), alreadyExisted };
        }),
    }),
    betaZodTool({
      name: "find_exercise_guide",
      description:
        "Search the free-exercise-db illustration catalog by ENGLISH exercise name (translate first, e.g. 'Sentadilla goblet' → 'goblet squat', 'Jalón al pecho' → 'lat pulldown'). Returns up to 5 candidates (id, name, primaryMuscles, equipment, images: start position first). Pick the one that matches the movement and equipment; use its id as guideRef and its image paths as guideImages, unchanged.",
      inputSchema: z.object({
        query: z.string().trim().min(2).max(80).describe("English exercise name, e.g. 'barbell bench press'"),
      }),
      run: ({ query }) => respond(async () => ({ candidates: await findExerciseGuides(query) })),
    }),
    betaZodTool({
      name: "get_exercise_guide",
      description:
        "Get the stored how-to guide of an exercise (Spanish instructions, tips, commonMistakes, guideRef, guideImages). Call it when the athlete asks how to do an exercise and answer from it; if it is empty, write one and save it with update_exercise_guide.",
      inputSchema: z.object({ exerciseId: z.uuid() }),
      run: ({ exerciseId }) => respond(() => getExerciseGuide(userId, exerciseId)),
    }),
    betaZodTool({
      name: "update_exercise_guide",
      description:
        "Add or replace the how-to guide of an existing exercise: guideRef + guideImages from find_exercise_guide and Spanish instructions (3-6 steps), tips (2-3) and commonMistakes (2-3). Send only the fields you change; null clears a field. The athlete sees it on the exercise screen. A shared library exercise (admins only) changes for every member: ask first and set confirmGlobalEdit only after an explicit yes.",
      inputSchema: updateExerciseGuideSchema,
      run: (input) =>
        mutating("update_exercise_guide", () => updateExerciseGuide(userId, input, { canEditGlobal: ctx.isAdmin, confirmGlobal: true })),
    }),
    betaZodTool({
      name: "log_workout",
      description:
        "Save a workout session: strength sets and/or cardio entries, using exercise ids. Call once per session after resolving exercises. Returns what was saved, XP gained and newly unlocked achievements (celebrate them).",
      inputSchema: logWorkoutSchema,
      run: (input) =>
        mutating("log_workout", async () => {
          const result = await logWorkout(userId, input);
          ctx.unlocked.push(...result.unlocked);
          return result;
        }),
    }),
    betaZodTool({
      name: "get_exercise_history",
      description: "Recent sessions of one exercise, newest first (sets, top weight, e1RM, or cardio values). Call to review progress.",
      inputSchema: z.object({
        exerciseId: z.uuid(),
        limit: z.number().int().min(1).max(50).default(10),
      }),
      run: ({ exerciseId, limit }) => respond(() => getExerciseHistory(userId, exerciseId, limit)),
    }),
    betaZodTool({
      name: "get_recommendation",
      description:
        "Progression engine output for the next session of an exercise (weightKg, targetReps, sets, reasonCode, reason; or cardio duration/speed/incline), with this week's mesocycle phase already applied (phase: label, rpeRange, effort, deload, note). Call this before recommending ANY number: never invent weights, reps or cardio values.",
      inputSchema: z.object({ exerciseId: z.uuid() }),
      run: ({ exerciseId }) => respond(() => getRecommendation(userId, exerciseId)),
    }),
    betaZodTool({
      name: "update_athlete_profile",
      description:
        "Update the athlete profile (name, goals, experience, bodyweightKg, targetWeightKg, birthYear, sex, heightCm, bodyFatPct, activityLevel, motivations, focusAreas, trainingDays, sessionMinutes, equipment, injuries) and/or add a line to coach notes with appendCoachNote. Send only the fields you learned. goals is the full list of goals (send every goal, not just the new one); the primary goal is recomputed from it. daysPerWeek follows trainingDays and equipmentAccess follows equipment automatically. Call when you learn durable facts: injuries, preferences, schedule, goals, body data.",
      inputSchema: updateProfileSchema,
      run: (input) => mutating("update_athlete_profile", () => updateProfile(userId, input)),
    }),
    betaZodTool({
      name: "create_routine",
      description:
        "Create a weekly routine (days 1=Monday … 7=Sunday, each with exercises, sets and rep range) and by default make it the active one. Call only when the athlete asks for or accepts a routine.",
      inputSchema: createRoutineSchema,
      run: (input) => mutating("create_routine", () => createRoutine(userId, input)),
    }),
    betaZodTool({
      name: "get_active_routine",
      description: "Get the active routine with exercise names per day (null if none).",
      inputSchema: z.object({}),
      run: () => respond(() => getActiveRoutine(userId)),
    }),
    betaZodTool({
      name: "delete_last_log",
      description:
        "Undo the most recent log and the achievements it unlocked: a whole workout logged in one go, or only the last exercise appended to a guided training session (the rest of that session stays). Only a workout dated within the last 7 days can be undone: for an older one it returns an error, so tell the athlete it can no longer be undone and never call it again to reach earlier logs. Call only when the athlete says the last log was wrong or asks to undo it.",
      inputSchema: z.object({}),
      run: () => mutating("delete_last_log", async () => ({ deleted: await deleteLastWorkout(userId) })),
    }),
    betaZodTool({
      name: "restart_mesocycle",
      description:
        "Restart the active routine's 4-week cycle: the current week (from its Monday) becomes week 1 'Inicio'. Call only when the athlete asks for it or agrees (e.g. after a long break, illness or a trip). Returns the new current phase and the 4-week plan.",
      inputSchema: z.object({}),
      run: () => mutating("restart_mesocycle", () => restartCycle(userId)),
    }),
    betaZodTool({
      name: "edit_routine",
      description:
        "Make ONE change to a day of the ACTIVE routine without creating a new routine (the 4-week cycle keeps running): replace an exercise (keeps its sets and rep range unless you pass them), remove one (a day keeps at least one), add one (defaults to the exercise's own rep range and target sets; optional 1-based position), move one to a 1-based position, update its sets/repMin/repMax, or rename the day. Use exercise ids from get_active_routine and find_exercise. Call it once per change; it returns the updated day. Prefer it over create_routine for small changes the athlete asks for.",
      inputSchema: editRoutineSchema,
      run: (input) => mutating("edit_routine", () => editRoutineDay(userId, input)),
    }),
    betaZodTool({
      name: "log_body_weight",
      description:
        "Save a weigh-in the athlete reports (kg, optional date YYYY-MM-DD, default today). It also updates the profile bodyweight used by the guidelines. Call it when they tell you their weight; never guess a weight.",
      inputSchema: logBodyWeightSchema,
      run: (input) => mutating("log_body_weight", () => logBodyWeight(userId, input)),
    }),
  ];
}
