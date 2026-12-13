/**
 * Planned 4-week mesocycles against a real Postgres (runs only with TEST_DATABASE_URL).
 * The cycle is pinned with cycle_start_date so the dates below are deterministic:
 * anchor 2026-10-05 (Monday) → week 3 "Pico" 10-19…10-25, week 4 "Descarga"
 * 10-26…11-01, cycle 2 starts 11-02.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, onDate, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;
/** The athlete every call acts as (services take the user id first). */
let uid = "";
const ANCHOR = "2026-10-05";

describe.skipIf(!TEST_URL)("mesocycle periodization (service layer, real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let s: {
    findExercises: typeof import("@/server/exercises/service").findExercises;
    createExercise: typeof import("@/server/exercises/service").createExercise;
    createRoutine: typeof import("@/server/routines/service").createRoutine;
    getCycleStatus: typeof import("@/server/routines/service").getCycleStatus;
    restartCycle: typeof import("@/server/routines/service").restartCycle;
    logWorkout: typeof import("@/server/workouts/service").logWorkout;
    getRecommendation: typeof import("@/server/progression/service").getRecommendation;
    getAthleteSummary: typeof import("@/server/athlete/service").getAthleteSummary;
  };
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    uid = await createTestUser("athlete@example.com");
    await (await import("@/db/seed")).seed();

    const exercises = await import("@/server/exercises/service");
    const routines = await import("@/server/routines/service");
    s = {
      findExercises: exercises.findExercises,
      createExercise: exercises.createExercise,
      createRoutine: routines.createRoutine,
      getCycleStatus: routines.getCycleStatus,
      restartCycle: routines.restartCycle,
      logWorkout: (await import("@/server/workouts/service")).logWorkout,
      getRecommendation: (await import("@/server/progression/service")).getRecommendation,
      getAthleteSummary: (await import("@/server/athlete/service")).getAthleteSummary,
    };
    const [bench] = await s.findExercises(uid, "Press de banca");
    const [walk] = await s.findExercises(uid, "Caminata en cinta");
    const { exercise: row } = await s.createExercise(uid, 
      { name: "Remo periodizado", type: "strength", muscleGroup: "back", repMin: 8, repMax: 12, targetSets: 3 },
      "manual",
    );
    ids.bench = bench!.id;
    ids.walk = walk!.id;
    ids.row = row.id;
    await s.createRoutine(uid, {
      name: "Ciclo de prueba",
      days: [1, 3, 5].map((dayOfWeek) => ({
        dayOfWeek,
        title: "Cuerpo completo",
        exercises: [
          { exerciseId: ids.bench!, sets: 3, repMin: 6, repMax: 10 },
          { exerciseId: ids.row!, sets: 3, repMin: 8, repMax: 12 },
          { exerciseId: ids.walk!, sets: 1, repMin: 1, repMax: 1 },
        ],
      })),
    });
    await db.execute(sql`update routines set cycle_start_date = ${ANCHOR} where active`);
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("deload week: fewer sets and ~10 % less load on top of the engine; the week after resumes from pre-deload numbers", async () => {
    // Peak week: 3×10 at 50 kg (top of the 6–10 range) → the engine says 52.5 kg × 6.
    await onDate("2026-10-19", () => s.logWorkout(uid, { performedOn: "2026-10-19", strength: [{ exerciseId: ids.bench!, sets: [10, 10, 10].map((reps) => ({ weightKg: 50, reps, rpe: 8 })) }] }));

    const peak = await s.getRecommendation(uid, ids.bench!, {}, { date: "2026-10-21" });
    expect(peak.recommendation).toMatchObject({ reasonCode: "increase", weightKg: 52.5, sets: 3, targetReps: 6 });
    expect(peak.phase).toMatchObject({ phase: "peak", deload: false, rpeRange: { min: 8, max: 8 } }); // seeded profile: beginner

    const deload = await s.getRecommendation(uid, ids.bench!, {}, { date: "2026-10-27" });
    expect(deload.recommendation).toMatchObject({ reasonCode: "increase", weightKg: 47.5, sets: 2, targetReps: 6 });
    expect(deload.phase).toMatchObject({ phase: "deload", deload: true, rpeRange: { min: 5, max: 6 } });
    expect(deload.recommendation.reason).toMatch(/descarga/i);

    // The athlete trains the deload as prescribed: 2×6 at 47.5 kg.
    await onDate("2026-10-27", () => s.logWorkout(uid, { performedOn: "2026-10-27", strength: [{ exerciseId: ids.bench!, sets: [6, 6].map((reps) => ({ weightKg: 47.5, reps, rpe: 5 })) }] }));

    // Still inside the deload week: same numbers (the deload session is not the new baseline).
    const later = await s.getRecommendation(uid, ids.bench!, {}, { date: "2026-10-30" });
    expect(later.recommendation).toMatchObject({ weightKg: 47.5, sets: 2 });

    // Cycle 2, week 1: the lighter deload work is ignored → back to 52.5 kg × 6, 3 sets.
    const next = await s.getRecommendation(uid, ids.bench!, {}, { date: "2026-11-03" });
    expect(next.recommendation).toMatchObject({ reasonCode: "increase", weightKg: 52.5, sets: 3, targetReps: 6 });
    expect(next.lastSession?.performedOn).toBe("2026-10-19");
    expect(next.phase).toMatchObject({ phase: "base", title: "Ciclo 2 · Semana 1 — Inicio" });
  });

  it("deload-week sessions never trigger the reactive stall deload", async () => {
    // Two normal sessions at 40 kg, then a deload-week session at the same weight with fewer reps.
    await onDate("2026-10-06", () => s.logWorkout(uid, { performedOn: "2026-10-06", strength: [{ exerciseId: ids.row!, sets: [8, 8, 8].map((reps) => ({ weightKg: 40, reps })) }] }));
    await onDate("2026-10-13", () => s.logWorkout(uid, { performedOn: "2026-10-13", strength: [{ exerciseId: ids.row!, sets: [9, 8, 8].map((reps) => ({ weightKg: 40, reps })) }] }));
    await onDate("2026-10-28", () => s.logWorkout(uid, { performedOn: "2026-10-28", strength: [{ exerciseId: ids.row!, sets: [8, 8].map((reps) => ({ weightKg: 40, reps })) }] }));

    const rec = await s.getRecommendation(uid, ids.row!, {}, { date: "2026-11-02" });
    expect(rec.recommendation).toMatchObject({ reasonCode: "add_reps", weightKg: 40, targetReps: 10, sets: 3 });
  });

  it("cardio: ~30 % shorter in the deload week, then resumes from the pre-deload session", async () => {
    await onDate("2026-10-21", () => s.logWorkout(uid, { performedOn: "2026-10-21", cardio: [{ exerciseId: ids.walk!, durationMin: 30, speedKmh: 5, inclinePct: 2, rpe: 6 }] }));

    const deload = await s.getRecommendation(uid, ids.walk!, {}, { date: "2026-10-28" });
    expect(deload.recommendation).toMatchObject({ durationMin: 21, speedKmh: 5.3, inclinePct: 2 });

    await onDate("2026-10-29", () => s.logWorkout(uid, { performedOn: "2026-10-29", cardio: [{ exerciseId: ids.walk!, durationMin: 21, speedKmh: 5.3, inclinePct: 2, rpe: 4 }] }));
    const next = await s.getRecommendation(uid, ids.walk!, {}, { date: "2026-11-04" });
    expect(next.recommendation).toMatchObject({ durationMin: 30, speedKmh: 5.3, inclinePct: 2 });
    expect(next.phase?.phase).toBe("base");
  });

  it("a routine created on a Friday anchors to the next Monday (Semana 0 · Adaptación before it)", async () => {
    await db.execute(sql`update routines set cycle_start_date = null, created_at = '2026-10-09T12:00:00Z' where active`);
    expect((await s.getCycleStatus(uid, "2026-10-10"))?.current).toMatchObject({
      phase: "adaptation",
      cycle: 0,
      title: "Semana 0 · Adaptación",
      nextPhaseDate: "2026-10-12",
    });
    expect((await s.getCycleStatus(uid, "2026-10-12"))?.current).toMatchObject({ phase: "base", cycle: 1, weekInCycle: 1 });
    expect((await s.getCycleStatus(uid, "2026-11-02"))?.current).toMatchObject({ phase: "deload", cycle: 1, weekInCycle: 4 });
  });

  it("restarting the cycle makes the current week 'Inicio' and the coach summary reports the phase", async () => {
    const restarted = await s.restartCycle(uid, "2026-11-04");
    expect(restarted.current).toMatchObject({ anchorDate: "2026-11-02", cycle: 1, weekInCycle: 1, phase: "base", nextPhaseDate: "2026-11-09" });
    expect(restarted.weeks.map((w) => w.label)).toEqual(["Inicio", "Carga", "Pico", "Descarga"]);

    const summary = await s.getAthleteSummary(uid);
    expect(summary.mesocycle?.anchorDate).toBe("2026-11-02");
    expect(summary.mesocycle?.effort).toMatch(/^esfuerzo /);
    expect(summary.mesocycle?.nextPhaseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("after switching routines, a deload session is not the new working weight (TR-08)", async () => {
    // The 10-27 bench session (2×6 at 47.5 kg) was logged in a deload week and marked so.
    const [marked] = await db.execute<{ deload: boolean }>(sql`select deload from workouts where performed_on = '2026-10-27'`);
    expect(marked?.deload).toBe(true);

    // A new routine has another cycle: its anchor no longer covers 10-27.
    await s.createRoutine(uid, {
      name: "Rutina nueva",
      days: [2, 4].map((dayOfWeek) => ({ dayOfWeek, title: "Torso", exercises: [{ exerciseId: ids.bench!, sets: 3, repMin: 6, repMax: 10 }] })),
    });
    const rec = await s.getRecommendation(uid, ids.bench!, {}, { date: "2026-11-03" });
    expect(rec.lastSession?.performedOn).toBe("2026-10-19");
    expect(rec.recommendation).toMatchObject({ reasonCode: "increase", weightKg: 52.5, targetReps: 6 });
  });
});
