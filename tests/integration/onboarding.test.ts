/**
 * Onboarding questionnaire → guidelines → deterministic starter routine (the
 * no-API-key fallback), against a real Postgres. Runs only with TEST_DATABASE_URL;
 * the database is wiped.
 */
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, truncateTables } from "./helpers";
import type { OnboardingInput } from "@/server/schemas";

const TEST_URL = process.env.TEST_DATABASE_URL;
/** The athlete every call acts as (services take the user id first). */
let uid = "";

const ANSWERS: OnboardingInput = {
  name: "Ana",
  birthYear: 1970,
  sex: "female",
  heightCm: 165,
  bodyweightKg: 72,
  bodyFatPct: null,
  activityLevel: "sedentary",
  goal: "fat_loss",
  experience: "beginner",
  trainingDays: [5, 1, 3],
  sessionMinutes: 45,
  equipmentAccess: "home_dumbbells",
  injuries: "  Molestia en la rodilla derecha  ",
};

describe.skipIf(!TEST_URL)("onboarding (service layer, real database)", () => {
  let onboarding: typeof import("@/server/onboarding/service");
  let athlete: typeof import("@/server/athlete/service");
  let routines: typeof import("@/server/routines/service");
  let exercises: typeof import("@/server/exercises/service");
  let isEquipmentCompatible: typeof import("@/domain/routineBuilder").isEquipmentCompatible;
  let closeDb: () => Promise<void>;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    const db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    uid = await createTestUser("athlete@example.com");
    await (await import("@/db/seed")).seed();
    onboarding = await import("@/server/onboarding/service");
    athlete = await import("@/server/athlete/service");
    routines = await import("@/server/routines/service");
    exercises = await import("@/server/exercises/service");
    isEquipmentCompatible = (await import("@/domain/routineBuilder")).isEquipmentCompatible;
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("a fresh profile has not completed onboarding", async () => {
    expect(await onboarding.isOnboardingCompleted(uid)).toBe(false);
    const summary = await athlete.getAthleteSummary(uid);
    expect(summary.profile.onboardingCompleted).toBe(false);
    expect(summary.guidelines.missing).toContain("birthYear");
    expect(summary.guidelines.nutrition).toBeNull();
  });

  it("rejects invalid answers", async () => {
    await expect(onboarding.completeOnboarding(uid, { ...ANSWERS, trainingDays: [] })).rejects.toThrow();
    await expect(onboarding.completeOnboarding(uid, { ...ANSWERS, trainingDays: [1, 1] })).rejects.toThrow();
    await expect(onboarding.completeOnboarding(uid, { ...ANSWERS, heightCm: 20 })).rejects.toThrow();
    expect(await onboarding.isOnboardingCompleted(uid)).toBe(false);
  });

  it("saves the profile and, without the AI coach, creates a routine only on the chosen weekdays", async () => {
    const result = await onboarding.completeOnboarding(uid, ANSWERS, { createStarterRoutine: true });

    expect(result.profile).toMatchObject({
      name: "Ana",
      trainingDays: [1, 3, 5],
      daysPerWeek: 3,
      heightCm: 165,
      bodyweightKg: 72,
      equipmentAccess: "home_dumbbells",
      injuries: "Molestia en la rodilla derecha",
    });
    expect(result.profile.onboardingCompletedAt).toBeInstanceOf(Date);
    expect(await onboarding.isOnboardingCompleted(uid)).toBe(true);

    // Guidelines: age ≥ 50 + sedentary with injuries → conservative start; fat loss never below BMR.
    const g = result.guidelines;
    expect(g.split.code).toBe("full_body");
    expect(g.safety.conservativeStart).toBe(true);
    expect(g.safety.flags.map((f) => f.code)).toEqual(expect.arrayContaining(["age_50_plus", "sedentary_injuries"]));
    expect(g.nutrition!.calories.target).toBeGreaterThanOrEqual(g.body.bmrKcal!);

    const routine = result.routine!;
    expect(routine).not.toBeNull();
    expect(routine.days.map((d) => d.dayOfWeek)).toEqual([1, 3, 5]);
    const catalog = new Map((await exercises.listExercises(uid)).map((e) => [e.id, e]));
    for (const day of routine.days) {
      expect(day.exercises.length).toBeGreaterThan(0);
      for (const item of day.exercises) {
        const exercise = catalog.get(item.exerciseId)!;
        expect(isEquipmentCompatible(exercise.equipment, "home_dumbbells")).toBe(true);
      }
    }
    expect((await routines.getActiveRoutine(uid))?.id).toBe(routine.id);
    // Sedentary walking guidance: an equipment-free walk is in the routine.
    expect(routine.days.flatMap((d) => d.exercises.map((e) => e.exerciseName))).toContain("Caminata al aire libre");
  });

  it("the coach summary includes the new profile fields and the guidelines", async () => {
    const summary = await athlete.getAthleteSummary(uid);
    expect(summary.profile).toMatchObject({
      onboardingCompleted: true,
      trainingDays: [1, 3, 5],
      trainingDayNames: ["Lunes", "Miércoles", "Viernes"],
      sessionMinutes: 45,
      activityLevel: "sedentary",
    });
    expect(summary.guidelines.missing).toEqual([]);
    expect(summary.guidelines.nutrition?.proteinG.target).toBeGreaterThan(0);
    expect(summary.activeRoutine?.name).toMatch(/^Rutina inicial/);
  });

  it("with the AI coach available, onboarding saves the profile but leaves the routine to the coach", async () => {
    const before = await routines.getActiveRoutine(uid);
    const result = await onboarding.completeOnboarding(uid, { ...ANSWERS, equipmentAccess: "full_gym" });
    expect(result.routine).toBeNull();
    expect((await routines.getActiveRoutine(uid))?.id).toBe(before?.id);
  });

  it("bodyweight only: every exercise needs no equipment", async () => {
    const result = await onboarding.completeOnboarding(uid, 
      { ...ANSWERS, equipmentAccess: "bodyweight", trainingDays: [2, 4, 6, 7], experience: "intermediate" },
      { createStarterRoutine: true },
    );
    expect(result.routine!.days.map((d) => d.dayOfWeek)).toEqual([2, 4, 6, 7]);
    const catalog = new Map((await exercises.listExercises(uid)).map((e) => [e.id, e]));
    for (const item of result.routine!.days.flatMap((d) => d.exercises)) {
      expect(isEquipmentCompatible(catalog.get(item.exerciseId)!.equipment, "bodyweight")).toBe(true);
    }
  });

  it("profile updates keep daysPerWeek consistent with trainingDays", async () => {
    const updated = await athlete.updateProfile(uid, { trainingDays: [6, 2] });
    expect(updated).toMatchObject({ trainingDays: [2, 6], daysPerWeek: 2 });
    await expect(athlete.updateProfile(uid, { daysPerWeek: 5 })).rejects.toThrow(/trainingDays/);
    expect(await athlete.updateProfile(uid, { daysPerWeek: 2, heightCm: 166 })).toMatchObject({ heightCm: 166, daysPerWeek: 2 });
  });

  it("onboarding v2: equipment list, focus areas, motivations, target weight and the recomposition goal", async () => {
    const result = await onboarding.completeOnboarding(uid, 
      {
        ...ANSWERS,
        name: undefined,
        equipmentAccess: undefined,
        equipment: ["machines", "dumbbells"],
        goal: "recomposition",
        motivations: ["health", "stress_relief"],
        focusAreas: ["chest", "glutes"],
        targetWeightKg: 68,
        trainingDays: [2, 4, 6],
      },
      { createStarterRoutine: true },
    );
    expect(result.profile).toMatchObject({
      name: "Ana", // an omitted name keeps the saved one
      goal: "recomposition",
      equipment: ["dumbbells", "machines"],
      equipmentAccess: "basic_gym",
      motivations: ["health", "stress_relief"],
      focusAreas: ["chest", "glutes"],
      targetWeightKg: 68,
    });
    expect(result.guidelines.weightGoal).toMatchObject({ kind: "loss", deltaKg: -4 });
    expect(result.guidelines.nutrition?.macros.fatG).toBeGreaterThan(0);

    const routine = result.routine!;
    expect(routine.days.map((d) => d.dayOfWeek)).toEqual([2, 4, 6]);
    const catalog = new Map((await exercises.listExercises(uid)).map((e) => [e.id, e]));
    const used = routine.days.flatMap((d) => d.exercises.map((e) => catalog.get(e.exerciseId)!));
    const { isAvailableWithEquipment } = await import("@/domain/equipment");
    for (const e of used) expect(isAvailableWithEquipment(e.equipment, ["dumbbells", "machines"])).toBe(true);
    // Machines count: a machine or cable exercise is in the routine.
    expect(used.some((e) => ["Máquina", "Polea"].includes(e.equipment))).toBe(true);

    const summary = await athlete.getAthleteSummary(uid);
    expect(summary.profile).toMatchObject({
      motivations: ["health", "stress_relief"],
      focusAreas: ["chest", "glutes"],
      equipment: ["dumbbells", "machines"],
      targetWeightKg: 68,
    });
    expect(summary.guidelines.weightGoal?.dates).not.toBeNull();
    expect(summary.guidelines.rest).toMatchObject({ min: 60, max: 90 });
  });

  it("full body is exclusive and full gym implies everything", async () => {
    const result = await onboarding.completeOnboarding(uid, {
      ...ANSWERS,
      equipmentAccess: undefined,
      equipment: ["full_gym"],
      focusAreas: ["full_body", "chest"],
    });
    expect(result.profile.focusAreas).toEqual(["full_body"]);
    expect(result.profile.equipmentAccess).toBe("full_gym");
    expect(result.profile.equipment).toHaveLength(6);
  });

  it("profile updates: the equipment list derives the access level; a different access level alone clears it", async () => {
    expect(await athlete.updateProfile(uid, { equipment: ["bodyweight", "kettlebells"] })).toMatchObject({
      equipment: ["bodyweight", "kettlebells"],
      equipmentAccess: "home_dumbbells",
    });
    expect(await athlete.updateProfile(uid, { equipmentAccess: "home_dumbbells" })).toMatchObject({
      equipment: ["bodyweight", "kettlebells"],
    });
    expect(await athlete.updateProfile(uid, { equipmentAccess: "full_gym" })).toMatchObject({ equipment: null, equipmentAccess: "full_gym" });
    expect(await athlete.updateProfile(uid, { focusAreas: ["glutes", "full_body"], motivations: [], targetWeightKg: null })).toMatchObject({
      focusAreas: ["full_body"],
      motivations: null,
      targetWeightKg: null,
    });
    await expect(athlete.updateProfile(uid, { equipment: [] })).rejects.toThrow();
  });

  it("several goals: the primary goal is derived and secondary goals reach the guidelines and the routine", async () => {
    const result = await onboarding.completeOnboarding(
      uid,
      // Not a deconditioned start (that one never uses the heavy strength range).
      { ...ANSWERS, experience: "intermediate", activityLevel: "moderate", goal: undefined, goals: ["strength", "fat_loss", "hypertrophy"] },
      { createStarterRoutine: true },
    );
    expect(result.profile).toMatchObject({ goal: "recomposition", goals: ["hypertrophy", "strength", "fat_loss"] });
    expect(result.guidelines.goals).toEqual({ primary: "recomposition", secondary: ["hypertrophy", "strength", "fat_loss"] });
    expect(result.guidelines.reps.firstCompound).toEqual({ min: 3, max: 6 });
    for (const day of result.routine!.days.filter((d) => d.title !== "Cardio y core")) {
      expect(day.exercises[0]).toMatchObject({ repMin: 3, repMax: 6 });
    }
    const summary = await athlete.getAthleteSummary(uid);
    expect(summary.profile).toMatchObject({ goal: "recomposition", goals: ["hypertrophy", "strength", "fat_loss"] });

    // Profile updates recompute the primary goal; a legacy single goal replaces the list.
    expect(await athlete.updateProfile(uid, { goals: ["general", "strength"] })).toMatchObject({ goal: "strength", goals: ["strength", "general"] });
    expect(await athlete.updateProfile(uid, { name: "Ana" })).toMatchObject({ goal: "strength", goals: ["strength", "general"] });
    expect(await athlete.updateProfile(uid, { goal: "hypertrophy" })).toMatchObject({ goal: "hypertrophy", goals: ["hypertrophy"] });
    await expect(athlete.updateProfile(uid, { goals: [] })).rejects.toThrow();
    await expect(athlete.updateProfile(uid, { goals: ["strength", "strength"] })).rejects.toThrow();
    await expect(onboarding.completeOnboarding(uid, { ...ANSWERS, goal: undefined })).rejects.toThrow();
  });

  it("the legacy single goal still completes onboarding as a one-goal list", async () => {
    const result = await onboarding.completeOnboarding(uid, ANSWERS);
    expect(result.profile).toMatchObject({ goal: "fat_loss", goals: ["fat_loss"] });
  });
});
