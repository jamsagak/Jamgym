/**
 * Routine switches against a real Postgres (runs only with TEST_DATABASE_URL): the streak
 * keeps counting under the routine that was active on each day (GAM-7), and a saved routine
 * activated mid-week starts that day instead of showing the week's past days as missed (TR-09).
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, onDate, truncateTables } from "./helpers";
import { addDays } from "@/domain/dates";

const TEST_URL = process.env.TEST_DATABASE_URL;
let uid = "";

describe.skipIf(!TEST_URL)("routine history: streak and week across switches (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let date: string;
  let s: {
    findExercises: typeof import("@/server/exercises/service").findExercises;
    createRoutine: typeof import("@/server/routines/service").createRoutine;
    activateSavedRoutine: typeof import("@/server/routines/service").activateSavedRoutine;
    getWeekPlan: typeof import("@/server/routines/service").getWeekPlan;
    logWorkout: typeof import("@/server/workouts/service").logWorkout;
    getTrainingStreak: typeof import("@/server/gamification/service").getTrainingStreak;
  };
  const ids: Record<string, string> = {};
  const everyDay = (exerciseId: string) =>
    [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({ dayOfWeek, title: "Día", exercises: [{ exerciseId, sets: 3, repMin: 8, repMax: 12 }] }));

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    uid = await createTestUser("history@example.com");
    await (await import("@/db/seed")).seed();
    date = (await import("@/server/clock")).today();
    const exercises = await import("@/server/exercises/service");
    const routines = await import("@/server/routines/service");
    s = {
      findExercises: exercises.findExercises,
      createRoutine: routines.createRoutine,
      activateSavedRoutine: routines.activateSavedRoutine,
      getWeekPlan: routines.getWeekPlan,
      logWorkout: (await import("@/server/workouts/service")).logWorkout,
      getTrainingStreak: (await import("@/server/gamification/service")).getTrainingStreak,
    };
    for (const [key, name] of [
      ["bench", "Press de banca"],
      ["curl", "Curl femoral"],
    ] as const) {
      const [found] = await s.findExercises(uid, name);
      ids[key] = found!.id;
    }
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("a routine switch keeps the streak: earlier days follow the routine active then (GAM-7)", async () => {
    // Routine A (every day) since 10 days ago, trained on each of the last 9 days.
    await s.createRoutine(uid, { name: "Rutina A", days: everyDay(ids.bench!) });
    await db.execute(sql`update routines set created_at = now() - interval '10 days' where active`);
    for (let i = 9; i >= 1; i--) {
      const day = addDays(date, -i);
      await onDate(day, () => s.logWorkout(uid, { performedOn: day, strength: [{ exerciseId: ids.bench!, sets: [{ weightKg: 40, reps: 10 }] }] }));
    }
    expect(await s.getTrainingStreak(uid, date)).toBe(9);

    // Routine B replaces it today: the streak used to restart at 0 here.
    await s.createRoutine(uid, { name: "Rutina B", days: everyDay(ids.bench!) });
    expect(await s.getTrainingStreak(uid, date)).toBe(9);
    const [a] = await db.execute<{ deactivated: boolean }>(sql`select deactivated_at is not null as deactivated from routines where name = 'Rutina A'`);
    expect(a?.deactivated).toBe(true);
  });

  it("a saved routine activated mid-week starts that day: past days are not 'Pendiente' (TR-09)", async () => {
    // Saved long ago, never active; it trains an exercise nobody logged this week.
    const saved = await s.createRoutine(uid, { name: "Guardada", activate: false, days: everyDay(ids.curl!) });
    await db.execute(sql`update routines set created_at = now() - interval '40 days' where id = ${saved.id}`);

    await s.activateSavedRoutine(uid, saved.id, date);
    const week = await s.getWeekPlan(uid, date);
    expect(week?.routineStartedOn).toBe(date);
    const past = week!.days.filter((d) => d.date < date);
    expect(past.every((d) => d.status === "inactive")).toBe(true);
    expect(week!.days.find((d) => d.date === date)?.status).toBe("today");

    // The streak still follows A on the days before today.
    expect(await s.getTrainingStreak(uid, date)).toBe(9);
  });
});
