import { OnboardingWizard } from "@/components/onboarding/OnboardingWizard";
import { getProfile } from "@/server/athlete/service";
import { today } from "@/server/clock";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cuestionario · Jamgym" };

export default async function OnboardingPage() {
  const profile = await getProfile();
  const repeat = profile.onboardingCompletedAt !== null;
  const str = (n: number | null) => (n === null ? "" : String(n));

  return (
    <main className="flex flex-col gap-4">
      <header>
        <p className="text-sm text-lime-300">{repeat ? "Actualiza tus datos" : "Bienvenido a Jamgym"}</p>
        <h1 className="text-2xl font-bold">{repeat ? "Repetir cuestionario" : "Creemos tu plan"}</h1>
        <p className="text-sm text-zinc-400">Unas preguntas rápidas y tu coach te arma la rutina.</p>
      </header>
      <OnboardingWizard
        currentYear={Number(today().slice(0, 4))}
        initial={{
          name: profile.name,
          birthYear: str(profile.birthYear),
          sex: profile.sex ?? "",
          heightCm: str(profile.heightCm),
          bodyweightKg: str(profile.bodyweightKg),
          bodyFatPct: str(profile.bodyFatPct),
          activityLevel: profile.activityLevel ?? "",
          goal: profile.goal,
          experience: profile.experience,
          trainingDays: profile.trainingDays ?? [],
          sessionMinutes: profile.sessionMinutes ?? 60,
          equipmentAccess: profile.equipmentAccess ?? "",
          injuries: profile.injuries ?? "",
        }}
      />
    </main>
  );
}
