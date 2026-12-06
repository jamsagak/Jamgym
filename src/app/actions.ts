"use server";

/**
 * Server actions for the manual UI. They call the SAME services the AI coach
 * tools use, so data written here is immediately visible to the coach.
 */
import { revalidatePath } from "next/cache";
import { isCoachEnabled } from "@/ai/coach";
import { updateProfile } from "@/server/athlete/service";
import { toUserMessage } from "@/server/errors";
import { createExercise } from "@/server/exercises/service";
import type { UnlockedAchievement } from "@/server/gamification/service";
import { completeOnboarding } from "@/server/onboarding/service";
import type { CreateExerciseInput, LogWorkoutInput, OnboardingInput, UpdateProfileInput } from "@/server/schemas";
import { deleteLastWorkout, logWorkout } from "@/server/workouts/service";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

function refresh() {
  revalidatePath("/", "layout");
}

export async function logWorkoutAction(
  input: LogWorkoutInput,
): Promise<ActionResult<{ unlocked: UnlockedAchievement[]; xpGained: number }>> {
  try {
    const result = await logWorkout(input);
    refresh();
    return { ok: true, data: { unlocked: result.unlocked, xpGained: result.xpGained } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function deleteLastWorkoutAction(): Promise<ActionResult<{ title: string } | null>> {
  try {
    const deleted = await deleteLastWorkout();
    refresh();
    return { ok: true, data: deleted ? { title: deleted.title } : null };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function createExerciseAction(
  input: CreateExerciseInput,
): Promise<ActionResult<{ id: string; alreadyExisted: boolean }>> {
  try {
    const { exercise, alreadyExisted } = await createExercise(input, "manual");
    refresh();
    return { ok: true, data: { id: exercise.id, alreadyExisted } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function updateProfileAction(input: UpdateProfileInput): Promise<ActionResult> {
  try {
    await updateProfile(input);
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
  try {
    const coach = isCoachEnabled();
    // Always create the rule-based starter routine, so the user has a routine even
    // if the coach call fails afterwards. The coach then personalizes it.
    await completeOnboarding(input, { createStarterRoutine: true });
    refresh();
    return { ok: true, data: { next: coach ? "/coach?start=onboarding" : "/?rutina=nueva" } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
