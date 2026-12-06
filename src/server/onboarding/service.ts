import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { athleteProfile, type AthleteProfileRow } from "@/db/schema";
import type { TrainingGuidelines } from "@/domain/bodyMetrics";
import { buildStarterRoutine } from "@/domain/routineBuilder";
import { ensureProfileRow } from "../athlete/repository";
import { guidelinesForProfile, sortDays } from "../athlete/service";
import { UserFacingError } from "../errors";
import { listExercises } from "../exercises/service";
import { createRoutine, type RoutineView } from "../routines/service";
import { onboardingSchema, type OnboardingInput } from "../schemas";

export async function isOnboardingCompleted(): Promise<boolean> {
  const profile = await ensureProfileRow(getDb());
  return profile.onboardingCompletedAt !== null;
}

export interface OnboardingResult {
  profile: AthleteProfileRow;
  guidelines: TrainingGuidelines;
  /** Set only when `createStarterRoutine` was requested (no AI coach available). */
  routine: RoutineView | null;
}

/**
 * Saves the questionnaire answers, marks onboarding as completed and returns the
 * computed guidelines. With `createStarterRoutine` (used when the AI coach is not
 * configured) it also builds and activates a deterministic routine, so onboarding
 * always ends with a routine.
 */
export async function completeOnboarding(
  raw: OnboardingInput,
  opts: { createStarterRoutine?: boolean } = {},
): Promise<OnboardingResult> {
  const input = onboardingSchema.parse(raw);
  const db = getDb();
  const current = await ensureProfileRow(db);
  const trainingDays = sortDays(input.trainingDays);
  const injuries = input.injuries.trim();

  const [profile] = await db
    .update(athleteProfile)
    .set({
      name: input.name,
      birthYear: input.birthYear,
      sex: input.sex,
      heightCm: input.heightCm,
      bodyweightKg: input.bodyweightKg,
      bodyFatPct: input.bodyFatPct ?? null,
      activityLevel: input.activityLevel,
      goal: input.goal,
      experience: input.experience,
      trainingDays,
      daysPerWeek: trainingDays.length,
      sessionMinutes: input.sessionMinutes,
      equipmentAccess: input.equipmentAccess,
      injuries: injuries || null,
      onboardingCompletedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(athleteProfile.id, current.id))
    .returning();
  if (!profile) throw new Error("Profile update returned no row");

  const guidelines = guidelinesForProfile(profile);
  const routine = opts.createStarterRoutine ? await createStarterRoutine(profile, guidelines) : null;
  return { profile, guidelines, routine };
}

/** Builds the deterministic starter routine from the guidelines and the exercise catalog, and activates it. */
export async function createStarterRoutine(
  profile?: AthleteProfileRow,
  guidelines?: TrainingGuidelines,
): Promise<RoutineView> {
  const p = profile ?? (await ensureProfileRow(getDb()));
  const g = guidelines ?? guidelinesForProfile(p);
  const trainingDays = p.trainingDays?.length ? p.trainingDays : defaultTrainingDays(p.daysPerWeek);
  const catalog = await listExercises();
  const built = buildStarterRoutine({
    trainingDays,
    split: g.split,
    reps: g.reps,
    cardio: g.cardio,
    equipmentAccess: p.equipmentAccess ?? "full_gym",
    conservativeStart: g.safety.conservativeStart,
    catalog,
  });
  if (!built.days.length) {
    throw new UserFacingError("No encontré ejercicios compatibles con tu equipamiento para crear la rutina.");
  }
  return createRoutine({ name: built.name, activate: true, days: built.days });
}

/** Spread N days across the week when the athlete never picked weekdays. */
function defaultTrainingDays(daysPerWeek: number): number[] {
  const patterns: Record<number, number[]> = {
    1: [1],
    2: [1, 4],
    3: [1, 3, 5],
    4: [1, 2, 4, 5],
    5: [1, 2, 3, 4, 5],
    6: [1, 2, 3, 4, 5, 6],
    7: [1, 2, 3, 4, 5, 6, 7],
  };
  return patterns[Math.min(7, Math.max(1, daysPerWeek))] ?? [1, 3, 5];
}
