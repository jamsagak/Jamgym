/**
 * Editing the active routine against a real Postgres (runs only with TEST_DATABASE_URL):
 * saving an edited day keeps the same routine row and its mesocycle anchor, the coach
 * edits go through the same service, and today-only changes never touch the routine.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_TABLES, createTestUser } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;
/** The athlete every call acts as (services take the user id first). */
let uid = "";
const ANCHOR = "2026-10-05";

describe.skipIf(!TEST_URL)("routine editing (service layer, real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let routines: typeof import("@/server/routines/service");
  let training: typeof import("@/server/training/service");
  let editor: typeof import("@/server/routines/editor");
  const ids: Record<string, string> = {};
  let routineId = "";

  const activeRow = async () => {
    const rows = await db.execute<{ id: string; cycle_start_date: string | null; created_at: string; days: unknown }>(
      sql`select id, cycle_start_date::text, created_at::text, days from routines where active`,
    );
    return rows[0]!;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await db.execute(
      sql.raw(`truncate table ${ALL_TABLES} restart identity cascade`),
    );
    uid = await createTestUser("athlete@example.com");
    await (await import("@/db/seed")).seed();
    routines = await import("@/server/routines/service");
    training = await import("@/server/training/service");
    editor = await import("@/server/routines/editor");
    const { findExercises } = await import("@/server/exercises/service");
    for (const [key, name] of [
      ["bench", "Press de banca"],
      ["dbBench", "Press de banca con mancuernas"],
      ["row", "Remo con barra"],
      ["squat", "Sentadilla"],
      ["flies", "Aperturas en polea"],
      ["walk", "Caminata en cinta"],
    ] as const) {
      const [match] = await findExercises(uid, name);
      ids[key] = match!.id;
    }
    const created = await routines.createRoutine(uid, {
      name: "Rutina editable",
      days: [
        {
          dayOfWeek: 1,
          title: "Cuerpo completo A",
          exercises: [
            { exerciseId: ids.bench!, sets: 4, repMin: 6, repMax: 10 },
            { exerciseId: ids.row!, sets: 3, repMin: 8, repMax: 12 },
            { exerciseId: ids.walk!, sets: 1, repMin: 1, repMax: 1 },
          ],
        },
        { dayOfWeek: 3, title: "Pierna", exercises: [{ exerciseId: ids.squat!, sets: 3, repMin: 5, repMax: 8 }] },
      ],
    });
    routineId = created.id;
    await db.execute(sql`update routines set cycle_start_date = ${ANCHOR} where active`);
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("saving an edited day keeps the routine row, the other days and the mesocycle anchor", async () => {
    const before = await activeRow();
    const cycleBefore = await routines.getCycleStatus(uid, "2026-10-21");

    const saved = await routines.saveRoutineDay(uid, {
      routineId,
      dayOfWeek: 1,
      title: "Empuje y tirón",
      exercises: [
        { exerciseId: ids.row!, sets: 3, repMin: 8, repMax: 12 },
        { exerciseId: ids.dbBench!, sets: 4, repMin: 6, repMax: 10 },
        { exerciseId: ids.flies!, sets: 2, repMin: 12, repMax: 15 },
      ],
    });

    expect(saved.id).toBe(routineId);
    expect(saved.cycleAnchor).toBe(ANCHOR);
    const after = await activeRow();
    expect(after.id).toBe(before.id);
    expect(after.cycle_start_date).toBe(ANCHOR);
    expect(after.created_at).toBe(before.created_at);
    expect(await routines.getCycleStatus(uid, "2026-10-21")).toEqual(cycleBefore);
    const [count] = await db.execute<{ n: number }>(sql`select count(*)::int as n from routines`);
    expect(count!.n).toBe(1);

    const monday = saved.days.find((d) => d.dayOfWeek === 1)!;
    expect(monday.title).toBe("Empuje y tirón");
    expect(monday.exercises.map((e) => e.exerciseName)).toEqual(["Remo con barra", "Press de banca con mancuernas", "Aperturas en polea"]);
    expect(saved.days.find((d) => d.dayOfWeek === 3)?.exercises).toHaveLength(1);
  });

  it("keeps the created_at-derived anchor when the cycle was never restarted", async () => {
    await db.execute(sql`update routines set cycle_start_date = null, created_at = '2026-10-09T12:00:00Z' where active`);
    const anchor = (await routines.getActiveRoutine(uid))!.cycleAnchor;
    await routines.saveRoutineDay(uid, {
      dayOfWeek: 3,
      title: "Pierna",
      exercises: [{ exerciseId: ids.squat!, sets: 4, repMin: 5, repMax: 8 }],
    });
    const routine = (await routines.getActiveRoutine(uid))!;
    expect(routine.cycleAnchor).toBe(anchor);
    expect(routine.days.find((d) => d.dayOfWeek === 3)?.exercises[0]?.sets).toBe(4);
    await db.execute(sql`update routines set cycle_start_date = ${ANCHOR} where active`);
  });

  it("rejects invalid saves: stale routine, rest day, empty day, duplicates, unknown exercise", async () => {
    const base = { dayOfWeek: 1, title: "X", exercises: [{ exerciseId: ids.bench!, sets: 3, repMin: 8, repMax: 12 }] };
    await expect(routines.saveRoutineDay(uid, { ...base, routineId: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow(/cambió/);
    await expect(routines.saveRoutineDay(uid, { ...base, dayOfWeek: 2 })).rejects.toThrow(/no tiene entrenamiento/);
    await expect(routines.saveRoutineDay(uid, { ...base, exercises: [] })).rejects.toThrow();
    await expect(routines.saveRoutineDay(uid, { ...base, exercises: [base.exercises[0]!, base.exercises[0]!] })).rejects.toThrow();
    await expect(
      routines.saveRoutineDay(uid, { ...base, exercises: [{ exerciseId: "00000000-0000-4000-8000-000000000000", sets: 3, repMin: 8, repMax: 12 }] }),
    ).rejects.toThrow(/no existen/);
  });

  it("coach edits apply the same operations: replace keeps sets, add uses defaults, move, update, rename, remove", async () => {
    const replaced = await routines.editRoutineDay(uid, { dayOfWeek: 1, operation: "replace", exerciseId: ids.dbBench!, newExerciseId: ids.bench! });
    expect(replaced.routineId).toBe(routineId);
    expect(replaced.day.exercises[1]).toMatchObject({ exerciseId: ids.bench, sets: 4, repMin: 6, repMax: 10 });

    await routines.editRoutineDay(uid, { dayOfWeek: 1, operation: "remove", exerciseId: ids.flies! });
    const added = await routines.editRoutineDay(uid, { dayOfWeek: 1, operation: "add", newExerciseId: ids.flies!, position: 1 });
    expect(added.day.exercises[0]).toMatchObject({ exerciseId: ids.flies, sets: 3, repMin: 10, repMax: 15 }); // the exercise's own defaults

    const moved = await routines.editRoutineDay(uid, { dayOfWeek: 1, operation: "move", exerciseId: ids.flies!, position: 3 });
    expect(moved.day.exercises.map((e) => e.exerciseId)).toEqual([ids.row, ids.bench, ids.flies]);

    const updated = await routines.editRoutineDay(uid, { dayOfWeek: 1, operation: "update", exerciseId: ids.bench!, sets: 5, repMax: 8 });
    expect(updated.day.exercises[1]).toMatchObject({ sets: 5, repMin: 6, repMax: 8 });

    const renamed = await routines.editRoutineDay(uid, { dayOfWeek: 1, operation: "rename", title: "Torso" });
    expect(renamed.day.title).toBe("Torso");

    await expect(routines.editRoutineDay(uid, { dayOfWeek: 3, operation: "remove", exerciseId: ids.squat! })).rejects.toThrow(/al menos un ejercicio/);
    await expect(routines.editRoutineDay(uid, { dayOfWeek: 1, operation: "add", newExerciseId: ids.row! })).rejects.toThrow(/ya está/);
    await expect(routines.editRoutineDay(uid, { dayOfWeek: 1, operation: "replace", exerciseId: ids.bench! })).rejects.toThrow();
    expect((await activeRow()).cycle_start_date).toBe(ANCHOR);
  });

  it("today-only changes build a different plan without changing the routine", async () => {
    const before = (await activeRow()).days;
    const plan = await training.getTrainingPlan(uid, 1, "2026-10-19", [
      { exerciseId: ids.dbBench!, sets: 5, repMin: 6, repMax: 8 },
      { exerciseId: ids.row!, sets: 3, repMin: 8, repMax: 12 },
    ]);
    expect(plan?.todayOnly).toBe(true);
    expect(plan?.items.map((i) => i.exerciseId)).toEqual([ids.dbBench, ids.row]);
    expect(plan?.routineExercises.map((e) => e.exerciseId)).toEqual([ids.row, ids.bench, ids.flies]);
    expect(plan?.routineId).toBe(routineId);
    expect((await activeRow()).days).toEqual(before);

    const normal = await training.getTrainingPlan(uid, 1, "2026-10-19");
    expect(normal?.todayOnly).toBe(false);
    expect(normal?.items.map((i) => i.exerciseId)).toEqual([ids.row, ids.bench, ids.flies]);
  });

  it("the editor read model lists the day and a picker catalog with the athlete's equipment", async () => {
    const data = await editor.getDayEditorData(uid, 1);
    expect(data?.routineId).toBe(routineId);
    expect(data?.exercises.map((e) => e.exerciseId)).toEqual([ids.row, ids.bench, ids.flies]);
    expect(data?.names[ids.bench!]).toBe("Press de banca");
    expect(data?.picker.catalog.length).toBeGreaterThan(50);
    expect(data?.picker.catalog.find((c) => c.id === ids.bench)?.thumbnail).toMatch(/\.jpg$/);
    expect(await editor.getDayEditorData(uid, 2)).toBeNull();
  });
});
