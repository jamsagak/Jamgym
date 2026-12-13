import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { athleteProfile, type AthleteProfileRow } from "@/db/schema";
import type { TrainingGuidelines } from "@/domain/bodyMetrics";
import { equipmentAccessFromItems, normalizeEquipment, normalizeFocusAreas } from "@/domain/equipment";
import { normalizeGoals, resolvePrimaryGoal } from "@/domain/goals";
import { injuryAreas } from "@/domain/injuries";
import { buildStarterRoutine, spreadTrainingDays } from "@/domain/routineBuilder";
import type { EquipmentItem, FocusArea } from "@/domain/types";
import { ensureProfileRow } from "../athlete/repository";
import { recordWeightChange, withCurrentBodyweight } from "../body/currentWeight";
import { today } from "../clock";
import { guidelinesForProfile, sortDays } from "../athlete/service";
import { UserFacingError } from "../errors";
import { listExercises } from "../exercises/service";
import { createRoutine, type RoutineView } from "../routines/service";
import { onboardingSchema, type OnboardingInput } from "../schemas";

export async function isOnboardingCompleted(userId: string): Promise<boolean> {
  const profile = await ensureProfileRow(getDb(), userId);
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
  userId: string,
  raw: OnboardingInput,
  opts: { createStarterRoutine?: boolean } = {},
): Promise<OnboardingResult> {
  const input = onboardingSchema.parse(raw);
  const db = getDb();
  const current = await ensureProfileRow(db, userId);
  const trainingDays = sortDays(input.trainingDays);
  const injuries = input.injuries.trim();
  const equipment = input.equipment ? normalizeEquipment(input.equipment) : null;
  const equipmentAccess = equipment ? equipmentAccessFromItems(equipment) : input.equipmentAccess!;
  const focusAreas = normalizeFocusAreas(input.focusAreas);
  // The schema guarantees goals or the legacy single goal; the primary goal is derived.
  const goals = normalizeGoals(input.goals ?? [input.goal]);

  const profile = await db.transaction(async (tx) => {
    const [row] = await tx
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
        goal: resolvePrimaryGoal(goals),
        goals,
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
      .where(and(eq(athleteProfile.id, current.id), eq(athleteProfile.userId, userId)))
      .returning();
    if (!row) throw new Error("Profile update returned no row");
    // The questionnaire's weight is today's weigh-in, so Cuerpo and Perfil show the same number.
    await recordWeightChange(tx, userId, input.bodyweightKg, today());
    return withCurrentBodyweight(tx, row);
  });

  const guidelines = guidelinesForProfile(profile);
  const routine = opts.createStarterRoutine ? await createStarterRoutine(userId, profile, guidelines) : null;
  return { profile, guidelines, routine };
}

/** Builds the deterministic starter routine from the guidelines and the exercise catalog, and activates it. */
export async function createStarterRoutine(
  userId: string,
  profile?: AthleteProfileRow,
  guidelines?: TrainingGuidelines,
): Promise<RoutineView> {
  const db = getDb();
  const p = profile ?? (await withCurrentBodyweight(db, await ensureProfileRow(db, userId)));
  const g = guidelines ?? guidelinesForProfile(p);
  const trainingDays = p.trainingDays?.length ? p.trainingDays : spreadTrainingDays(p.daysPerWeek);
  const catalog = await listExercises(userId);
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
    injuryAreas: injuryAreas(p.injuries),
  });
  if (!built.days.length) {
    throw new UserFacingError("No encontré ejercicios compatibles con tu equipamiento para crear la rutina.");
  }
  return createRoutine(userId, { name: built.name, activate: true, days: built.days });
}
