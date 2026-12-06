/**
 * Exercise guides against a real Postgres: seed backfill (NULL-only, idempotent)
 * and the guide service used by the coach. Runs only with TEST_DATABASE_URL;
 * the database is wiped.
 */
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_TABLES, createTestUser } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;
/** The athlete every call acts as (services take the user id first). */
let uid = "";

describe.skipIf(!TEST_URL)("exercise guides (seed + service, real database)", () => {
  let db: ReturnType<typeof import("@/db/client").getDb>;
  let schema: typeof import("@/db/schema");
  let seedModule: typeof import("@/db/seed");
  let service: typeof import("@/server/exercises/service");
  let closeDb: () => Promise<void>;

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
    schema = await import("@/db/schema");
    seedModule = await import("@/db/seed");
    service = await import("@/server/exercises/service");
  });

  afterAll(async () => {
    await closeDb?.();
  });

  const bySlug = async (slug: string) => {
    const [row] = await db.select().from(schema.exercises).where(eq(schema.exercises.slug, slug));
    if (!row) throw new Error(`missing ${slug}`);
    return row;
  };

  it("backfills pre-existing exercises that have no guide (production upgrade path)", async () => {
    // Simulate a database seeded before guides existed.
    await db.insert(schema.exercises).values({ name: "Sentadilla", slug: "sentadilla", type: "strength", muscleGroup: "legs", createdBy: "seed" });
    const first = await seedModule.seed();
    expect(first.guidesBackfilled).toBe(seedModule.SEED_EXERCISES.length);

    const rows = await db.select().from(schema.exercises);
    expect(rows).toHaveLength(seedModule.SEED_EXERCISES.length);
    expect(rows.every((r) => r.instructions?.length && r.guideRef && r.guideImages?.length === 2)).toBe(true);
    expect((await bySlug("sentadilla")).guideImages).toEqual(["Barbell_Squat/0.jpg", "Barbell_Squat/1.jpg"]);
  });

  it("re-running the seed changes nothing and never overwrites user/coach values", async () => {
    expect((await seedModule.seed()).guidesBackfilled).toBe(0);

    const plank = await bySlug("plancha");
    await db
      .update(schema.exercises)
      .set({ tips: ["Mi consejo"], guideImages: null, commonMistakes: [] })
      .where(eq(schema.exercises.id, plank.id));

    expect((await seedModule.seed()).guidesBackfilled).toBe(1);
    const after = await bySlug("plancha");
    expect(after.tips).toEqual(["Mi consejo"]);
    expect(after.commonMistakes).toEqual([]);
    expect(after.guideImages).toEqual(["Plank/0.jpg", "Plank/1.jpg"]);
    expect((await seedModule.seed()).guidesBackfilled).toBe(0);
  });

  it("create_exercise stores a guide; update_exercise_guide edits it with validation", async () => {
    const { exercise } = await service.createExercise(uid, 
      {
        name: "Remo con mancuernas inclinado",
        type: "strength",
        muscleGroup: "back",
        guideRef: "Bent_Over_Two-Dumbbell_Row",
        guideImages: ["Bent_Over_Two-Dumbbell_Row/0.jpg", "Bent_Over_Two-Dumbbell_Row/1.jpg"],
        instructions: ["Inclínate con la espalda recta.", "Tira de las mancuernas hacia la cadera.", "Baja controlando."],
        tips: ["Codos pegados."],
        commonMistakes: ["Redondear la espalda."],
      },
      "ai",
    );
    expect(exercise.guideRef).toBe("Bent_Over_Two-Dumbbell_Row");

    const updated = await service.updateExerciseGuide(uid, { exerciseId: exercise.id, tips: ["Codos pegados.", "Mira al suelo."] });
    expect(updated.tips).toHaveLength(2);
    expect(updated.instructions).toHaveLength(3);

    // Arbitrary URLs and images from another entry are rejected.
    await expect(
      service.updateExerciseGuide(uid, { exerciseId: exercise.id, guideImages: ["https://evil.example/x.jpg"] }),
    ).rejects.toThrow();
    await expect(service.updateExerciseGuide(uid, { exerciseId: exercise.id, guideImages: ["Plank/0.jpg"] })).rejects.toThrow(
      /misma entrada/,
    );

    // Changing the ref without new images drops the stale ones.
    const reref = await service.updateExerciseGuide(uid, { exerciseId: exercise.id, guideRef: "One-Arm_Dumbbell_Row" });
    expect(reref.guideImages).toBeNull();

    // Without any field there is nothing to update.
    await expect(service.updateExerciseGuide(uid, { exerciseId: exercise.id })).rejects.toThrow(/No hay cambios/);
    expect((await service.getExerciseGuide(uid, exercise.id)).guideRef).toBe("One-Arm_Dumbbell_Row");
  });

  it("create_exercise without a guide attaches matched images and leaves the text empty", async () => {
    const { exercise } = await service.createExercise(uid, 
      { name: "Curl de pierna acostado", type: "strength", muscleGroup: "legs", equipment: "Máquina" },
      "manual",
    );
    expect(exercise.guideRef).toBe("Lying_Leg_Curls");
    expect(exercise.guideImages).toEqual(["Lying_Leg_Curls/0.jpg", "Lying_Leg_Curls/1.jpg"]);
    expect(exercise.instructions).toBeNull();

    // A ref without images gets that entry's images, never another entry's.
    const { exercise: withRef } = await service.createExercise(uid, 
      { name: "Mi press de pecho", type: "strength", muscleGroup: "chest", guideRef: "Machine_Bench_Press" },
      "ai",
    );
    expect(withRef.guideImages).toEqual(["Machine_Bench_Press/0.jpg", "Machine_Bench_Press/1.jpg"]);

    // No confident match: no image rather than a wrong one.
    const { exercise: unknown } = await service.createExercise(uid, 
      { name: "Ejercicio inventado del coach", type: "strength", muscleGroup: "legs" },
      "ai",
    );
    expect(unknown.guideRef).toBeNull();
    expect(unknown.guideImages).toBeNull();
  });

  it("the startup backfill fills missing images only, never overwriting, and is idempotent", async () => {
    const insert = (values: { name: string; slug: string; muscleGroup: "back" | "legs" | "chest"; equipment?: string; guideRef?: string | null; guideImages?: string[] | null }) =>
      db.insert(schema.exercises).values({ type: "strength", createdBy: "ai", ...values }).returning();
    // Created before guides existed (NULL) or with an empty list.
    await insert({ name: "Remo con mancuerna", slug: "remo-con-mancuerna", muscleGroup: "back", equipment: "Mancuernas" });
    await insert({ name: "Press de pecho máquina", slug: "press-de-pecho-maquina", muscleGroup: "chest", equipment: "Máquina", guideImages: [] });
    // A coach ref whose images were dropped: its own entry's images are used.
    await insert({ name: "Remo unilateral", slug: "remo-unilateral", muscleGroup: "back", guideRef: "One-Arm_Dumbbell_Row" });
    // Already illustrated by the coach: untouched even though the matcher would pick another entry.
    await insert({ name: "Sentadilla con pausa", slug: "sentadilla-con-pausa", muscleGroup: "legs", guideRef: "Box_Squat", guideImages: ["Box_Squat/0.jpg"] });

    const first = await seedModule.seed();
    // The three above plus the earlier exercise whose ref changed and lost its images.
    expect(first.imagesMatched).toBe(4);
    expect((await bySlug("remo-con-mancuernas-inclinado")).guideImages).toEqual(["One-Arm_Dumbbell_Row/0.jpg", "One-Arm_Dumbbell_Row/1.jpg"]);
    expect(first.imagesUnmatched).toContain("Ejercicio inventado del coach");
    expect((await bySlug("remo-con-mancuerna")).guideImages).toEqual(["Bent_Over_Two-Dumbbell_Row/0.jpg", "Bent_Over_Two-Dumbbell_Row/1.jpg"]);
    expect((await bySlug("press-de-pecho-maquina")).guideRef).toBe("Leverage_Chest_Press");
    expect((await bySlug("remo-unilateral")).guideImages).toEqual(["One-Arm_Dumbbell_Row/0.jpg", "One-Arm_Dumbbell_Row/1.jpg"]);
    const kept = await bySlug("sentadilla-con-pausa");
    expect([kept.guideRef, kept.guideImages]).toEqual(["Box_Squat", ["Box_Squat/0.jpg"]]);

    const second = await seedModule.seed();
    expect(second.imagesMatched).toBe(0);
    expect(second.guidesBackfilled).toBe(0);
    expect(second.imagesUnmatched).toEqual(first.imagesUnmatched);
  });
});
