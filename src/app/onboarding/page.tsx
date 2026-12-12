import { isCoachEnabled } from "@/ai/coach";
import { OnboardingWizard } from "@/components/onboarding/OnboardingWizard";
import { equipmentItemsFromAccess } from "@/domain/equipment";
import { goalsOf } from "@/domain/goals";
import { spreadTrainingDays } from "@/domain/routineBuilder";
import type { EquipmentItem, FocusArea, Motivation } from "@/domain/types";
import { getProfile } from "@/server/athlete/service";
import { today } from "@/server/clock";
import { requireUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cuestionario" };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export default async function OnboardingPage() {
  const user = await requireUser();
  const profile = await getProfile(user.id);
  const date = today();
  const currentYear = Number(date.slice(0, 4));
  // "Repetir cuestionario": pre-fill every answer from the saved profile.
  const repeat = profile.onboardingCompletedAt !== null;
  const daysPerWeek = profile.trainingDays?.length || profile.daysPerWeek || 3;

  return (
    <OnboardingWizard
      currentYear={currentYear}
      today={date}
      coachEnabled={isCoachEnabled() && coachEntitled(user)}
      repeat={repeat}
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
        equipment: ((profile.equipment as EquipmentItem[] | null) ?? equipmentItemsFromAccess(profile.equipmentAccess)),
        daysPerWeek,
        trainingDays: profile.trainingDays?.length ? profile.trainingDays : spreadTrainingDays(daysPerWeek),
        sessionMinutes: profile.sessionMinutes ?? 60,
        injuries: profile.injuries ?? "",
      }}
    />
  );
}
