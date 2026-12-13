"use server";

/**
 * Server actions for the manual UI. They call the SAME services the AI coach
 * tools use, so data written here is immediately visible to the coach. The user
 * always comes from the session (requireUser), never from the action's arguments.
 */
import { revalidatePath } from "next/cache";
import { isCoachEnabled } from "@/ai/coach";
import { updateProfile } from "@/server/athlete/service";
import { toUserMessage } from "@/server/errors";
import { createExercise } from "@/server/exercises/service";
import type { UnlockedAchievement } from "@/server/gamification/service";
import { completeOnboarding, isOnboardingCompleted } from "@/server/onboarding/service";
import { activateSavedRoutine, saveRoutineDay, type RoutineDayView } from "@/server/routines/service";
import type {
  CreateExerciseInput,
  FinishSessionInput,
  LogWorkoutInput,
  OnboardingInput,
  ReviseSessionSetsInput,
  SaveRoutineDayInput,
  SessionExerciseInput,
  UpdateProfileInput,
} from "@/server/schemas";
import type { RoutineExercise } from "@/db/schema";
import { today } from "@/server/clock";
import {
  finishWorkoutSession,
  getSessionSummary,
  getTrainingPlan,
  type SessionSummary,
  type TrainingPlan,
} from "@/server/training/service";
import { requireUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";
import { deleteLastWorkout, logSessionExercise, logWorkout, reviseSessionSets } from "@/server/workouts/service";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

function refresh() {
  revalidatePath("/", "layout");
}

/** `clientId`: id of this form submission, so a retry after a lost response saves nothing twice. */
export async function logWorkoutAction(
  input: LogWorkoutInput,
  clientId?: string,
): Promise<ActionResult<{ unlocked: UnlockedAchievement[]; xpGained: number; alreadySaved: boolean }>> {
  const user = await requireUser();
  try {
    const result = await logWorkout(user.id, input, { clientId });
    refresh();
    return { ok: true, data: { unlocked: result.unlocked, xpGained: result.xpGained, alreadySaved: result.alreadySaved } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function deleteLastWorkoutAction(): Promise<
  ActionResult<{ title: string; partial: boolean; exercises: string[] } | null>
> {
  const user = await requireUser();
  try {
    const deleted = await deleteLastWorkout(user.id);
    refresh();
    return {
      ok: true,
      data: deleted ? { title: deleted.title, partial: deleted.partial, exercises: deleted.exercises } : null,
    };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** Guided training: persists one finished exercise (creates the session workout on the first one). */
export async function logSessionExerciseAction(
  input: SessionExerciseInput,
): Promise<ActionResult<{ workoutId: string; unlocked: UnlockedAchievement[]; xpGained: number }>> {
  const user = await requireUser();
  try {
    const result = await logSessionExercise(user.id, input);
    refresh();
    return { ok: true, data: { workoutId: result.workoutId, unlocked: result.unlocked, xpGained: result.xpGained } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/**
 * Guided training: corrections to sets already saved (edited or deleted in the player), by key.
 * `workoutId` comes back null when nothing was left and the workout was removed.
 */
export async function reviseSessionSetsAction(
  input: ReviseSessionSetsInput,
): Promise<ActionResult<{ workoutId: string | null; unlocked: UnlockedAchievement[]; revoked: number }>> {
  const user = await requireUser();
  try {
    const result = await reviseSessionSets(user.id, input);
    refresh();
    return { ok: true, data: { workoutId: result.workoutId, unlocked: result.unlocked, revoked: result.revoked.length } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function getSessionSummaryAction(workoutId: string): Promise<ActionResult<SessionSummary>> {
  const user = await requireUser();
  try {
    return { ok: true, data: await getSessionSummary(user.id, workoutId) };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function finishWorkoutSessionAction(input: FinishSessionInput): Promise<ActionResult<SessionSummary>> {
  const user = await requireUser();
  try {
    const summary = await finishWorkoutSession(user.id, input);
    refresh();
    return { ok: true, data: summary };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function createExerciseAction(
  input: CreateExerciseInput,
): Promise<ActionResult<{ id: string; alreadyExisted: boolean }>> {
  const user = await requireUser();
  try {
    const { exercise, alreadyExisted } = await createExercise(user.id, input, "manual");
    refresh();
    return { ok: true, data: { id: exercise.id, alreadyExisted } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function updateProfileAction(input: UpdateProfileInput): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await updateProfile(user.id, input);
    refresh();
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/**
 * Saves the questionnaire and a deterministic starter routine, so onboarding always
 * ends with a routine. With the AI coach the client continues in /coach, where the
 * coach replaces the starter routine with a personalized one.
 */
export async function completeOnboardingAction(input: OnboardingInput): Promise<ActionResult<{ next: string }>> {
  const user = await requireUser();
  try {
    const coach = isCoachEnabled() && coachEntitled(user);
    // Always create the rule-based starter routine, so the user has a routine even
    // if the coach call fails afterwards. The coach then personalizes it.
    await completeOnboarding(user.id, input, { createStarterRoutine: true });
    refresh();
    return { ok: true, data: { next: coach ? "/coach?start=onboarding" : "/?rutina=nueva" } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/**
 * "Solo actualizar mis datos" when repeating the questionnaire: saves the answers to the
 * profile and keeps the active routine. Only after a first completed questionnaire (the first
 * one always creates a routine).
 */
export async function updateProfileFromQuestionnaireAction(input: OnboardingInput): Promise<ActionResult<{ next: string }>> {
  const user = await requireUser();
  try {
    if (!(await isOnboardingCompleted(user.id))) return { ok: false, error: "Termina el cuestionario para crear tu primera rutina." };
    await completeOnboarding(user.id, input);
    refresh();
    return { ok: true, data: { next: "/perfil" } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** Routine editor (and "Guardar el cambio en mi rutina"): saves one day of the active routine. */
export async function saveRoutineDayAction(input: SaveRoutineDayInput): Promise<ActionResult<RoutineDayView>> {
  const user = await requireUser();
  try {
    const routine = await saveRoutineDay(user.id, input);
    refresh();
    const day = routine.days.find((d) => d.dayOfWeek === input.dayOfWeek);
    if (!day) throw new Error("Saved day missing from the routine");
    return { ok: true, data: day };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** Guided player preview: the day's plan with today-only exercises (nothing is saved). */
export async function getTodayTrainingPlanAction(
  dayOfWeek: number,
  exercises: RoutineExercise[],
): Promise<ActionResult<TrainingPlan>> {
  const user = await requireUser();
  try {
    const plan = await getTrainingPlan(user.id, dayOfWeek, today(), exercises);
    if (!plan) return { ok: false, error: "Ese día ya no está en tu rutina." };
    return { ok: true, data: plan };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/** "Rutinas guardadas": makes a saved routine (e.g. a copied one) the active routine. The id is checked against the user. */
export async function activateSavedRoutineAction(routineId: string): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await activateSavedRoutine(user.id, String(routineId ?? ""));
    refresh();
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
