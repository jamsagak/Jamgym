/**
 * Prepares a fresh e2e database: the exercise seed, the owner user, and a finished
 * questionnaire with a starter routine for the owner, so Hoy and Rutina show real content
 * instead of the onboarding redirect. Run after the migrations:
 *
 *   DATABASE_URL=postgres://…@localhost:5432/jamgym_e2e npx tsx e2e/fixture.ts
 *
 * Safe to re-run (an owner who already finished onboarding is left alone) and it refuses any
 * database that is not on this machine, so it can never touch a deployed one.
 */
import { closeDb } from "@/db/client";
import { seed } from "@/db/seed";
import { completeOnboarding, isOnboardingCompleted } from "@/server/onboarding/service";
import { ensureOwnerUser } from "@/server/users/owner";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function assertLocalDatabase(raw: string | undefined): void {
  if (!raw) throw new Error("[e2e fixture] DATABASE_URL is not set");
  const host = new URL(raw).hostname;
  if (!LOCAL_HOSTS.has(host)) throw new Error(`[e2e fixture] refusing a non-local database host (${host})`);
}

async function main(): Promise<void> {
  assertLocalDatabase(process.env.DATABASE_URL);
  await seed();
  const owner = await ensureOwnerUser();
  if (await isOnboardingCompleted(owner.id)) {
    console.log("[e2e fixture] owner already onboarded, nothing to do");
    return;
  }
  const { routine } = await completeOnboarding(
    owner.id,
    {
      name: "Socio E2E",
      birthYear: 1995,
      sex: "male",
      heightCm: 175,
      bodyweightKg: 78,
      activityLevel: "moderate",
      goals: ["hypertrophy"],
      experience: "intermediate",
      trainingDays: [1, 3, 5],
      sessionMinutes: 60,
      equipment: ["full_gym"],
    },
    { createStarterRoutine: true },
  );
  console.log(`[e2e fixture] owner onboarded with a ${routine?.days.length ?? 0}-day starter routine`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
