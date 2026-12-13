import { isCoachEnabled } from "@/ai/coach";
import { OnboardingWizard } from "@/components/onboarding/OnboardingWizard";
import { equipmentItemsFromAccess } from "@/domain/equipment";
import { goalsOf } from "@/domain/goals";
import type { CatalogExercise } from "@/domain/routineBuilder";
import { spreadTrainingDays } from "@/domain/routineBuilder";
import { EQUIPMENT_ITEMS, type EquipmentItem, type FocusArea, type Motivation } from "@/domain/types";
import { getProfile } from "@/server/athlete/service";
import { today } from "@/server/clock";
import { listExercises } from "@/server/exercises/service";
import { getActiveRoutine } from "@/server/routines/service";
import { getActiveLink } from "@/server/tnt/links";
import { requireUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cuestionario" };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Screens that link to "Repetir cuestionario": the exit (X) goes back there. */
const EXIT_PATHS = new Set(["/", "/perfil", "/rutina"]);

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await requireUser();
  const [profile, { from }, link, routine, exercises] = await Promise.all([
    getProfile(user.id),
    searchParams,
    getActiveLink(user.id),
    getActiveRoutine(user.id),
    listExercises(user.id),
  ]);
  const date = today();
  const currentYear = Number(date.slice(0, 4));
  // "Repetir cuestionario": pre-fill every answer from the saved profile.
  const repeat = profile.onboardingCompletedAt !== null;
  const daysPerWeek = profile.trainingDays?.length || profile.daysPerWeek || 3;
  const savedEquipment = (profile.equipment as EquipmentItem[] | null) ?? equipmentItemsFromAccess(profile.equipmentAccess);
  // TNT members train at a full gym: preselect it (they can still change it in Perfil).
  const gymMember = link !== null;
  const equipment = savedEquipment.length || !gymMember ? savedEquipment : [...EQUIPMENT_ITEMS];
  // The summary builds the same starter routine as the server, to show its real volume.
  const catalog: CatalogExercise[] = exercises.map(({ id, name, type, muscleGroup, equipment: gear, repMin, repMax }) => ({
    id,
    name,
    type,
    muscleGroup,
    equipment: gear,
    repMin,
    repMax,
  }));

  return (
    <OnboardingWizard
      currentYear={currentYear}
      today={date}
      coachEnabled={isCoachEnabled() && coachEntitled(user)}
      repeat={repeat}
      exitHref={repeat ? (from && EXIT_PATHS.has(from) ? from : "/perfil") : null}
      activeRoutineName={repeat ? (routine?.name ?? null) : null}
      skipEquipment={gymMember && equipment.includes("full_gym")}
      catalog={catalog}
      initial={{
        goals: repeat ? goalsOf(profile) : [],
        motivations: (profile.motivations ?? []) as Motivation[],
        focusAreas: (profile.focusAreas ?? []) as FocusArea[],
        experience: repeat ? profile.experience : "",
        activityLevel: profile.activityLevel ?? "",
        sex: profile.sex ?? "",
        age: profile.birthYear !== null ? clamp(currentYear - profile.birthYear, 14, 90) : 30,
        heightCm: profile.heightCm ?? 170,
        heightUnit: "cm",
        weightKg: profile.bodyweightKg ?? 70,
        weightUnit: "kg",
        targetWeightKg: profile.targetWeightKg,
        bodyFatPct: profile.bodyFatPct === null ? "" : String(profile.bodyFatPct),
        equipment,
        trainingDays: profile.trainingDays?.length ? profile.trainingDays : spreadTrainingDays(daysPerWeek),
        sessionMinutes: profile.sessionMinutes ?? 60,
        injuries: profile.injuries ?? "",
      }}
    />
  );
}
