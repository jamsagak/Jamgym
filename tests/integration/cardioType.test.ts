/**
 * Cardio type per exercise (migration 0020): the shared library gets a type from each
 * exercise's name, only the treadmill is prescribed speed and incline, and time-only machines
 * earn XP by duration. Runs only with TEST_DATABASE_URL; the database is wiped.
 */
import { readFileSync } from "node:fs";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestUser, truncateTables } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TEST_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_URL)("cardio type (real database)", () => {
  let db: ReturnType<typeof import("@/db/client").getDb>;
  let schema: typeof import("@/db/schema");
  let orm: typeof import("drizzle-orm");
  let progression: typeof import("@/server/progression/service");
  let exercisesService: typeof import("@/server/exercises/service");
  let workouts: typeof import("@/server/workouts/service");
  let closeDb: () => Promise<void>;
  let uid = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    await (await import("@/db/seed")).seed();
    uid = await createTestUser("cardio@example.com");
    schema = await import("@/db/schema");
    orm = await import("drizzle-orm");
    progression = await import("@/server/progression/service");
    exercisesService = await import("@/server/exercises/service");
    workouts = await import("@/server/workouts/service");
  });

  afterAll(async () => {
    await closeDb?.();
  });

  const typesBySlug = async () => {
    const rows = await db
      .select({ slug: schema.exercises.slug, cardioType: schema.exercises.cardioType, type: schema.exercises.type })
      .from(schema.exercises)
      .where(orm.isNull(schema.exercises.ownerUserId));
    return new Map(rows.map((r) => [r.slug, r]));
  };

  const EXPECTED = {
    "caminata-en-cinta": "treadmill",
    "correr-en-cinta": "treadmill",
    "bicicleta-estatica": "bike",
    eliptica: "elliptical",
    "remo-ergometro": "rower",
    "saltar-la-cuerda": "rope",
    escaladora: "stairs",
    "caminata-al-aire-libre": "other",
  };

  it("the seeded library has a type on every cardio exercise and none on strength", async () => {
    const rows = await typesBySlug();
    for (const [slug, type] of Object.entries(EXPECTED)) expect(rows.get(slug)?.cardioType, slug).toBe(type);
    expect(rows.get("press-de-banca")?.cardioType).toBeNull();
  });

  it("migration 0020's backfill types existing cardio rows by name with the same rules (rerun-safe)", async () => {
    await db.update(schema.exercises).set({ cardioType: null }).where(orm.eq(schema.exercises.type, "cardio"));
    const statements = readFileSync("./drizzle/0020_exercise_cardio_type.sql", "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s.includes("UPDATE"));
    expect(statements).toHaveLength(1);
    await db.execute(orm.sql.raw(statements[0]!));
    await db.execute(orm.sql.raw(statements[0]!));
    const rows = await typesBySlug();
    for (const [slug, type] of Object.entries(EXPECTED)) expect(rows.get(slug)?.cardioType, slug).toBe(type);
    expect(rows.get("press-de-banca")?.cardioType).toBeNull();
  });

  it("only the treadmill is prescribed speed and incline", async () => {
    const [treadmill] = await exercisesService.findExercises(uid, "caminata en cinta");
    const [bike] = await exercisesService.findExercises(uid, "bicicleta estática");
    const [t, b] = await progression.getRecommendations(uid, [{ exerciseId: treadmill!.id }, { exerciseId: bike!.id }]);
    expect(t).toMatchObject({ type: "cardio", cardioType: "treadmill", recommendation: { speedKmh: 4, inclinePct: 2 } });
    expect(b).toMatchObject({ type: "cardio", cardioType: "bike", recommendation: { kind: "start", durationMin: 10, speedKmh: 0, inclinePct: 0 } });
  });

  it("a bike session logged by time earns XP and progresses its duration", async () => {
    const [bike] = await exercisesService.findExercises(uid, "bicicleta estática");
    const result = await workouts.logWorkout(uid, { cardio: [{ exerciseId: bike!.id, durationMin: 20, rpe: 6 }] });
    expect(result.xpGained).toBeGreaterThanOrEqual(20);
    const rec = await progression.getRecommendation(uid, bike!.id);
    expect(rec).toMatchObject({ type: "cardio", recommendation: { kind: "duration", durationMin: 22, speedKmh: 0 } });
  });

  it("new cardio exercises get their type from the name", async () => {
    const { exercise } = await exercisesService.createExercise(uid, { name: "Bici de spinning", type: "cardio", muscleGroup: "cardio" });
    expect(exercise.cardioType).toBe("bike");
  });
});
