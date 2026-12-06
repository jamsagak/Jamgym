import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { athleteProfile, type AthleteProfileRow } from "@/db/schema";
import type { TrainingGuidelines } from "@/domain/bodyMetrics";
import { equipmentAccessFromItems, normalizeEquipment, normalizeFocusAreas } from "@/domain/equipment";
import { buildStarterRoutine, spreadTrainingDays } from "@/domain/routineBuilder";
import type { EquipmentItem, FocusArea } from "@/domain/types";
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
  const equipment = input.equipment ? normalizeEquipment(input.equipment) : null;
  const equipmentAccess = equipment ? equipmentAccessFromItems(equipment) : input.equipmentAccess!;
  const focusAreas = normalizeFocusAreas(input.focusAreas);

  const [profile] = await db
    .update(athleteProfile)
    .set({
      name: input.name || current.name,
      birthYear: input.birthYear,
      sex: input.sex,
      heightCm: input.heightCm,
      bodyweightKg: input.bodyweightKg,
      bodyFatPct: input.bodyFatPct ?? null,
      targetWeightKg: input.targetWeightKg ?? null,
      activityLevel: input.activityLevel,
      goal: input.goal,
      experience: input.experience,
      trainingDays,
      daysPerWeek: trainingDays.length,
      sessionMinutes: input.sessionMinutes,
      equipmentAccess,
      equipment,
      motivations: input.motivations.length ? input.motivations : null,
      focusAreas: focusAreas.length ? focusAreas : null,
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
  const trainingDays = p.trainingDays?.length ? p.trainingDays : spreadTrainingDays(p.daysPerWeek);
  const catalog = await listExercises();
  const built = buildStarterRoutine({
    trainingDays,
    split: g.split,
    reps: g.reps,
    cardio: g.cardio,
    equipmentAccess: p.equipmentAccess ?? "full_gym",
    equipment: (p.equipment as EquipmentItem[] | null) ?? null,
    focusAreas: (p.focusAreas as FocusArea[] | null) ?? null,
    conservativeStart: g.safety.conservativeStart,
    catalog,
  });
  if (!built.days.length) {
    throw new UserFacingError("No encontré ejercicios compatibles con tu equipamiento para crear la rutina.");
  }
  return createRoutine({ name: built.name, activate: true, days: built.days });
}
