/**
 * Integration test against a real Postgres. Runs only when TEST_DATABASE_URL is set
 * (docker compose creates `jamgym_test`). The database is wiped on every run, so
 * never point it at your real data.
 *
 *   TEST_DATABASE_URL=postgres://jamgym:jamgym@localhost:5433/jamgym_test npm test
 */
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isoWeekKey } from "@/domain/dates";
import { today } from "@/server/clock";
import { createTestUser, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;
/** The athlete every call acts as (services take the user id first). */
let uid = "";

describe.skipIf(!TEST_URL)("training flow (service layer, real database)", () => {
  // Imported lazily so DATABASE_URL points at the test database first.
  let services: {
    findExercises: typeof import("@/server/exercises/service").findExercises;
    createExercise: typeof import("@/server/exercises/service").createExercise;
    logWorkout: typeof import("@/server/workouts/service").logWorkout;
    deleteLastWorkout: typeof import("@/server/workouts/service").deleteLastWorkout;
    getRecommendation: typeof import("@/server/progression/service").getRecommendation;
    getAthleteSummary: typeof import("@/server/athlete/service").getAthleteSummary;
    createRoutine: typeof import("@/server/routines/service").createRoutine;
    listAchievements: typeof import("@/server/gamification/service").listAchievements;
    getAchievementTotals: typeof import("@/server/gamification/service").getAchievementTotals;
    getWeeklyMissions: typeof import("@/server/gamification/service").getWeeklyMissions;
  };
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

    const exercises = await import("@/server/exercises/service");
    const workouts = await import("@/server/workouts/service");
    services = {
      findExercises: exercises.findExercises,
      createExercise: exercises.createExercise,
      logWorkout: workouts.logWorkout,
      deleteLastWorkout: workouts.deleteLastWorkout,
      getRecommendation: (await import("@/server/progression/service")).getRecommendation,
      getAthleteSummary: (await import("@/server/athlete/service")).getAthleteSummary,
      createRoutine: (await import("@/server/routines/service")).createRoutine,
      listAchievements: (await import("@/server/gamification/service")).listAchievements,
      getAchievementTotals: (await import("@/server/gamification/service")).getAchievementTotals,
      getWeeklyMissions: (await import("@/server/gamification/service")).getWeeklyMissions,
    };
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("a manual log unlocks a PR achievement and feeds the progression engine", async () => {
    const [bench] = await services.findExercises(uid, "press banca");
    expect(bench?.name).toBe("Press de banca");

    const result = await services.logWorkout(uid, {
      strength: [{ exerciseId: bench!.id, sets: [10, 10, 10].map((reps) => ({ weightKg: 15, reps })) }],
    });
    const codes = result.unlocked.map((a) => a.code);
    expect(codes).toContain("workouts:1");
    expect(codes).toContain(`pr_weight:${bench!.id}:15`);
    expect(result.unlocked.find((a) => a.code.startsWith("pr_weight"))?.title).toBe(
      "Nuevo récord: 15 kg en Press de banca",
    );
    expect(result.xpGained).toBe(45);

    // Seeded bench range is 6–10: 3×10 at 15 kg → increase to 17.5 kg × 6.
    const rec = await services.getRecommendation(uid, bench!.id);
    expect(rec.type).toBe("strength");
    expect(rec.recommendation).toMatchObject({ reasonCode: "increase", weightKg: 17.5, targetReps: 6 });

    // The same data is what the coach sees through get_athlete_summary.
    const summary = await services.getAthleteSummary(uid);
    expect(summary.totalWorkouts).toBe(1);
    expect(summary.recentRecords.map((r) => r.title)).toContain("Nuevo récord: 15 kg en Press de banca");
  });

  it("logging the same weight again is not a record; beating it is (weight + e1RM)", async () => {
    const [bench] = await services.findExercises(uid, "Press de banca");
    const same = await services.logWorkout(uid, { strength: [{ exerciseId: bench!.id, sets: [{ weightKg: 15, reps: 8 }] }] });
    expect(same.unlocked.some((a) => a.code.startsWith("pr_"))).toBe(false);

    const better = await services.logWorkout(uid, {
      strength: [{ exerciseId: bench!.id, sets: [{ weightKg: 17.5, reps: 6, rpe: 9 }] }],
    });
    const codes = better.unlocked.map((a) => a.code);
    expect(codes).toContain(`pr_weight:${bench!.id}:17.5`);
    expect(codes.some((c) => c.startsWith(`pr_e1rm:${bench!.id}`))).toBe(true);
    expect(codes).toEqual(expect.arrayContaining([expect.stringMatching(/^week_3:/)]));
  });

  it("undo removes the last workout and the achievements it unlocked", async () => {
    const deleted = await services.deleteLastWorkout(uid);
    expect(deleted?.strengthSets).toBe(1);
    const codes = (await services.listAchievements(uid)).map((a) => a.code);
    expect(codes.some((c) => c.includes(":17.5"))).toBe(false);
    expect(codes.some((c) => c.endsWith(":15"))).toBe(true);
  });

  it("cardio logs, type validation, AI-created exercises and routines", async () => {
    const [walk] = await services.findExercises(uid, "caminata");
    const cardio = await services.logWorkout(uid, {
      cardio: [{ exerciseId: walk!.id, durationMin: 20, speedKmh: 5, inclinePct: 3, rpe: 6 }],
    });
    expect(cardio.unlocked.map((a) => a.code)).toContain(`pr_cardio_duration:${walk!.id}:20`);
    const rec = await services.getRecommendation(uid, walk!.id);
    expect(rec.recommendation).toMatchObject({ reasonCode: "duration", durationMin: 22 });

    await expect(
      services.logWorkout(uid, { strength: [{ exerciseId: walk!.id, sets: [{ weightKg: 10, reps: 10 }] }] }),
    ).rejects.toThrow(/cardio/);

    const created = await services.createExercise(uid, { name: "Remo con mancuerna", type: "strength", muscleGroup: "back" }, "ai");
    expect(created.alreadyExisted).toBe(false);
    expect(created.exercise.incrementKg).toBe(2.5);
    const again = await services.createExercise(uid, { name: "remo con mancuerna", type: "strength", muscleGroup: "back" }, "ai");
    expect(again.alreadyExisted).toBe(true);

    const routine = await services.createRoutine(uid, {
      name: "Full body",
      days: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        dayOfWeek,
        title: "Día completo",
        exercises: [{ exerciseId: created.exercise.id, sets: 3, repMin: 8, repMax: 12 }],
      })),
    });
    expect(routine.days[0]?.exercises[0]?.exerciseName).toBe("Remo con mancuerna");
    const summary = await services.getAthleteSummary(uid);
    expect(summary.activeRoutine?.name).toBe("Full body");
    expect(summary.weeklyMissions.missions.map((m) => m.id)).toContain("routine_today");
  });

  it("merges set-by-set logs of the same day into one session for progression", async () => {
    const { exercise } = await services.createExercise(uid, 
      { name: "Curl martillo", type: "strength", muscleGroup: "biceps", repMin: 8, repMax: 12, targetSets: 3 },
      "manual",
    );
    // Reported one set at a time (e.g. through the coach), all on the same date.
    for (let i = 0; i < 3; i++) {
      await services.logWorkout(uid, {
        performedOn: "2026-11-02",
        strength: [{ exerciseId: exercise.id, sets: [{ weightKg: 10, reps: 12 }] }],
      });
    }
    const rec = await services.getRecommendation(uid, exercise.id);
    expect(rec.recommendation).toMatchObject({ reasonCode: "increase" });
  });

  it("regression: without training invites the game layer awards exactly what it did before", async () => {
    const solo = await createTestUser("solo@example.com");
    const [bench] = await services.findExercises(solo, "press banca");
    const result = await services.logWorkout(solo, {
      strength: [{ exerciseId: bench!.id, sets: [10, 10, 10].map((reps) => ({ weightKg: 15, reps })) }],
    });
    const weekKey = isoWeekKey(today());
    expect(result.unlocked.map((a) => [a.code, a.xp]).sort()).toEqual(
      [
        ["workouts:1", 50],
        [`pr_weight:${bench!.id}:15`, 25],
        [`mission:${weekKey}:set_pr`, 30],
      ].sort(),
    );
    expect(result.xpGained).toBe(45);
    const totals = await services.getAchievementTotals(solo);
    expect(totals.count).toBe(result.unlocked.length);
    expect(totals.xp).toBe(result.unlocked.reduce((sum, a) => sum + a.xp, 0));
    const { missions } = await services.getWeeklyMissions(solo);
    expect(missions.map((m) => m.id)).not.toContain("train_together");
  });
});
