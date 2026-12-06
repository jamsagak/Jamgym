/**
 * Exercise guides against a real Postgres: seed backfill (NULL-only, idempotent)
 * and the guide service used by the coach. Runs only with TEST_DATABASE_URL;
 * the database is wiped.
 */
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const TEST_URL = process.env.TEST_DATABASE_URL;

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
      sql`truncate table achievements, strength_sets, cardio_logs, workouts, routines, chat_messages, athlete_profile, exercises restart identity cascade`,
    );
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
    const { exercise } = await service.createExercise(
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

    const updated = await service.updateExerciseGuide({ exerciseId: exercise.id, tips: ["Codos pegados.", "Mira al suelo."] });
    expect(updated.tips).toHaveLength(2);
    expect(updated.instructions).toHaveLength(3);

    // Arbitrary URLs and images from another entry are rejected.
    await expect(
      service.updateExerciseGuide({ exerciseId: exercise.id, guideImages: ["https://evil.example/x.jpg"] }),
    ).rejects.toThrow();
    await expect(service.updateExerciseGuide({ exerciseId: exercise.id, guideImages: ["Plank/0.jpg"] })).rejects.toThrow(
      /misma entrada/,
    );

    // Changing the ref without new images drops the stale ones.
    const reref = await service.updateExerciseGuide({ exerciseId: exercise.id, guideRef: "One-Arm_Dumbbell_Row" });
    expect(reref.guideImages).toBeNull();

    // Without any field there is nothing to update.
    await expect(service.updateExerciseGuide({ exerciseId: exercise.id })).rejects.toThrow(/No hay cambios/);
    expect((await service.getExerciseGuide(exercise.id)).guideRef).toBe("One-Arm_Dumbbell_Row");
  });
});
