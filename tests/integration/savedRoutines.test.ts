/**
 * Managing saved routines against a real Postgres (runs only with TEST_DATABASE_URL): rename,
 * edit a day by id and delete. Delete is a soft delete: the routine leaves every list and can
 * never be active again, but its past active period keeps feeding the streak history.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_URL)("saved routines: rename, edit and delete (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let routines: typeof import("@/server/routines/service");
  let repository: typeof import("@/server/routines/repository");
  let editor: typeof import("@/server/routines/editor");
  let owner = "";
  let stranger = "";
  let bench = "";
  let legCurl = "";
  const day = (dayOfWeek: number, exerciseId: string, title = "Día") => ({
    dayOfWeek,
    title,
    exercises: [{ exerciseId, sets: 3, repMin: 8, repMax: 12 }],
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    owner = await createTestUser("saved-owner@example.com");
    stranger = await createTestUser("saved-stranger@example.com");
    await (await import("@/db/seed")).seed();
    routines = await import("@/server/routines/service");
    repository = await import("@/server/routines/repository");
    editor = await import("@/server/routines/editor");
    const exercises = await import("@/server/exercises/service");
    bench = (await exercises.findExercises(owner, "Press de banca"))[0]!.id;
    legCurl = (await exercises.findExercises(owner, "Curl femoral"))[0]!.id;
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("renames a saved routine with the same rules as a new one, only for its owner", async () => {
    await routines.createRoutine(owner, { name: "Activa", days: [day(1, bench)] });
    const saved = await routines.createRoutine(owner, { name: "Guardada", activate: false, days: [day(1, bench), day(3, legCurl)] });

    const renamed = await routines.renameRoutine(owner, saved.id, "  Torso y pierna  ");
    expect(renamed.name).toBe("Torso y pierna");
    expect((await routines.listSavedRoutines(owner)).map((r) => r.name)).toEqual(["Torso y pierna"]);

    await expect(routines.renameRoutine(owner, saved.id, "x")).rejects.toThrow();
    await expect(routines.renameRoutine(stranger, saved.id, "Robada")).rejects.toThrow(/no encontrada/);
    await expect(routines.renameRoutine(owner, "not-a-uuid", "Otra")).rejects.toThrow(/no encontrada/);
    expect((await routines.getOwnRoutine(owner, saved.id))?.name).toBe("Torso y pierna");
  });

  it("edits one day of a saved routine by id without touching the active routine", async () => {
    const [saved] = await routines.listSavedRoutines(owner);
    const activeBefore = await routines.getActiveRoutine(owner);

    const view = await routines.saveOwnRoutineDay(owner, saved!.id, {
      dayOfWeek: 3,
      title: "Pierna pesada",
      exercises: [{ exerciseId: legCurl, sets: 5, repMin: 5, repMax: 5 }],
    });
    expect(view.days.find((d) => d.dayOfWeek === 3)).toMatchObject({ title: "Pierna pesada", exercises: [{ exerciseId: legCurl, sets: 5 }] });
    expect(view.days.find((d) => d.dayOfWeek === 1)?.title).toBe("Día");

    const activeAfter = await routines.getActiveRoutine(owner);
    expect(activeAfter?.id).toBe(activeBefore?.id);
    expect(activeAfter?.days).toEqual(activeBefore?.days);
    expect((await routines.listSavedRoutines(owner)).map((r) => r.id)).toEqual([saved!.id]);

    const editorData = await editor.getOwnRoutineDayEditorData(owner, saved!.id, 3);
    expect(editorData).toMatchObject({ routineId: saved!.id, title: "Pierna pesada" });
    expect(await editor.getOwnRoutineDayEditorData(owner, saved!.id, 2)).toBeNull();
    expect(await editor.getOwnRoutineDayEditorData(stranger, saved!.id, 3)).toBeNull();

    await expect(
      routines.saveOwnRoutineDay(owner, saved!.id, { dayOfWeek: 2, title: "Nuevo", exercises: [{ exerciseId: bench, sets: 3, repMin: 8, repMax: 12 }] }),
    ).rejects.toThrow(/no tiene entrenamiento/);
    await expect(
      routines.saveOwnRoutineDay(stranger, saved!.id, { dayOfWeek: 3, title: "Ajeno", exercises: [{ exerciseId: bench, sets: 3, repMin: 8, repMax: 12 }] }),
    ).rejects.toThrow(/no encontrada/);
  });

  it("never deletes the active routine, nor someone else's", async () => {
    const active = await routines.getActiveRoutine(owner);
    const [saved] = await routines.listSavedRoutines(owner);
    await expect(routines.deleteSavedRoutine(owner, active!.id)).rejects.toThrow(/rutina activa/);
    await expect(routines.deleteSavedRoutine(stranger, saved!.id)).rejects.toThrow(/no encontrada/);
    expect((await routines.listSavedRoutines(owner)).map((r) => r.id)).toEqual([saved!.id]);
    expect((await routines.getActiveRoutine(owner))?.id).toBe(active!.id);
  });

  it("a deleted routine leaves every list and can no longer be used, renamed or edited", async () => {
    const [saved] = await routines.listSavedRoutines(owner);
    await routines.deleteSavedRoutine(owner, saved!.id);

    expect(await routines.listSavedRoutines(owner)).toEqual([]);
    expect(await routines.getOwnRoutine(owner, saved!.id)).toBeNull();
    await expect(routines.activateSavedRoutine(owner, saved!.id)).rejects.toThrow(/no encontrada/);
    await expect(routines.renameRoutine(owner, saved!.id, "Otra vez")).rejects.toThrow(/no encontrada/);
    await expect(routines.deleteSavedRoutine(owner, saved!.id)).rejects.toThrow(/no encontrada/);
    const [row] = await db.execute<{ archived: boolean }>(sql`select archived_at is not null as archived from routines where id = ${saved!.id}`);
    expect(row?.archived).toBe(true);
  });

  it("a deleted routine that was active before still counts in the streak history", async () => {
    // "Antigua" active for 10 days, then replaced today: it becomes a saved routine with a period.
    const old = await routines.createRoutine(owner, { name: "Antigua", days: [day(2, bench)] });
    await db.execute(sql`update routines set created_at = now() - interval '10 days', activated_at = null where id = ${old.id}`);
    await routines.createRoutine(owner, { name: "Nueva", days: [day(4, legCurl)] });

    const before = await repository.getPastRoutinePeriods(db, owner);
    expect(before.some((p) => p.days.some((d) => d.dayOfWeek === 2))).toBe(true);

    await routines.deleteSavedRoutine(owner, old.id);
    expect((await routines.listSavedRoutines(owner)).map((r) => r.name)).not.toContain("Antigua");
    expect(await repository.getPastRoutinePeriods(db, owner)).toEqual(before);
  });

  it("trainer proposals keep their own flow: they cannot be renamed, edited or deleted here", async () => {
    const [proposal] = await db.execute<{ id: string }>(
      sql`insert into routines (user_id, name, active, days, source, status)
          values (${owner}, 'Propuesta', false, ${JSON.stringify([day(5, bench)])}::jsonb, 'trainer', 'proposed') returning id`,
    );
    await expect(routines.deleteSavedRoutine(owner, proposal!.id)).rejects.toThrow(/no encontrada/);
    await expect(routines.renameRoutine(owner, proposal!.id, "Mía")).rejects.toThrow(/no encontrada/);
    await expect(
      routines.saveOwnRoutineDay(owner, proposal!.id, { dayOfWeek: 5, title: "Mía", exercises: [{ exerciseId: legCurl, sets: 3, repMin: 8, repMax: 12 }] }),
    ).rejects.toThrow(/no encontrada/);
    expect(await routines.getOwnRoutine(owner, proposal!.id)).toBeNull();
    const [row] = await db.execute<{ status: string; archived: boolean }>(
      sql`select status, archived_at is not null as archived from routines where id = ${proposal!.id}`,
    );
    expect(row).toEqual({ status: "proposed", archived: false });
  });
});
