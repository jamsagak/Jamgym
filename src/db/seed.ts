/**
 * Idempotent seed: common exercises (Spanish names) with how-to guides, and an
 * empty athlete profile. Run with `npm run db:seed`; it also runs on every
 * container start.
 *
 * Guide images come from free-exercise-db (https://github.com/yuhonas/free-exercise-db),
 * public domain under the Unlicense; see seedGuides.ts.
 */
import { and, eq, inArray, isNull } from "drizzle-orm";
import { closeDb, getDb } from "./client";
import { athleteProfile, exercises } from "./schema";
import { SEED_GUIDES } from "./seedGuides";
import { guideBackfillPatch, type ExerciseGuide } from "../domain/exerciseGuide";
import type { ExerciseType, MuscleGroup } from "../domain/types";
import { slugify } from "../server/exercises/slug";

interface SeedExercise {
  name: string;
  type: ExerciseType;
  muscleGroup: MuscleGroup;
  equipment: string;
  repMin?: number;
  repMax?: number;
  targetSets?: number;
  incrementKg?: number;
  notes?: string;
}

const strength = (
  name: string,
  muscleGroup: MuscleGroup,
  equipment: string,
  extra: Partial<SeedExercise> = {},
): SeedExercise => ({ name, type: "strength", muscleGroup, equipment, ...extra });

const cardio = (name: string, equipment: string): SeedExercise => ({
  name,
  type: "cardio",
  muscleGroup: "cardio",
  equipment,
  repMin: 1,
  repMax: 1,
  targetSets: 1,
  incrementKg: 0,
});

export const SEED_EXERCISES: SeedExercise[] = [
  // Chest
  strength("Press de banca", "chest", "Barra", { repMin: 6, repMax: 10 }),
  strength("Press inclinado con mancuernas", "chest", "Mancuernas", { incrementKg: 2 }),
  strength("Aperturas en polea", "chest", "Polea", { repMin: 10, repMax: 15, incrementKg: 1 }),
  strength("Flexiones", "chest", "Peso corporal", { repMin: 8, repMax: 20, incrementKg: 0 }),
  // Back
  strength("Peso muerto", "back", "Barra", { repMin: 3, repMax: 6, incrementKg: 5 }),
  strength("Remo con barra", "back", "Barra", { repMin: 6, repMax: 10 }),
  strength("Jalón al pecho", "back", "Polea"),
  strength("Remo en polea baja", "back", "Polea"),
  strength("Dominadas", "back", "Peso corporal", { repMin: 4, repMax: 10, incrementKg: 2.5 }),
  // Shoulders
  strength("Press militar", "shoulders", "Barra", { repMin: 6, repMax: 10, incrementKg: 2.5 }),
  strength("Elevaciones laterales", "shoulders", "Mancuernas", { repMin: 12, repMax: 20, incrementKg: 1 }),
  strength("Face pull", "shoulders", "Polea", { repMin: 12, repMax: 20, incrementKg: 1 }),
  // Arms
  strength("Curl con barra", "biceps", "Barra", { incrementKg: 1 }),
  strength("Curl martillo", "biceps", "Mancuernas", { incrementKg: 1 }),
  strength("Extensión de tríceps con cuerda", "triceps", "Polea", { repMin: 10, repMax: 15, incrementKg: 1 }),
  strength("Fondos", "triceps", "Peso corporal", { repMin: 6, repMax: 12, incrementKg: 2.5 }),
  strength("Press francés", "triceps", "Barra Z", { incrementKg: 1 }),
  // Legs & glutes
  strength("Sentadilla", "legs", "Barra", { repMin: 5, repMax: 8 }),
  strength("Prensa", "legs", "Máquina", { repMin: 10, repMax: 15, incrementKg: 5 }),
  strength("Zancadas", "legs", "Mancuernas", { incrementKg: 2 }),
  strength("Extensión de cuádriceps", "legs", "Máquina", { repMin: 10, repMax: 15 }),
  strength("Curl femoral", "legs", "Máquina", { repMin: 10, repMax: 15 }),
  strength("Peso muerto rumano", "legs", "Barra"),
  strength("Elevación de talones", "legs", "Máquina", { repMin: 12, repMax: 20 }),
  strength("Hip thrust", "glutes", "Barra", { incrementKg: 5 }),
  // Core
  strength("Plancha", "core", "Peso corporal", {
    repMin: 30,
    repMax: 60,
    incrementKg: 0,
    notes: "Las repeticiones representan segundos.",
  }),
  strength("Crunch en polea", "core", "Polea", { repMin: 10, repMax: 15, incrementKg: 2.5 }),
  // Home / bodyweight friendly (so a starter routine works with any equipment)
  strength("Press de hombros con mancuernas", "shoulders", "Mancuernas", { incrementKg: 1 }),
  strength("Remo a una mano con mancuerna", "back", "Mancuernas", { incrementKg: 2 }),
  strength("Sentadilla goblet", "legs", "Mancuernas", { incrementKg: 2 }),
  strength("Peso muerto rumano con mancuernas", "legs", "Mancuernas", { incrementKg: 2 }),
  strength("Sentadilla con peso corporal", "legs", "Peso corporal", { repMin: 10, repMax: 20, incrementKg: 0 }),
  strength("Puente de glúteo", "glutes", "Peso corporal", { repMin: 10, repMax: 20, incrementKg: 0 }),
  strength("Remo invertido", "back", "Peso corporal", { repMin: 6, repMax: 15, incrementKg: 0 }),
  strength("Fondos en banco", "triceps", "Peso corporal", { repMin: 8, repMax: 15, incrementKg: 0 }),
  // Cardio
  cardio("Caminata al aire libre", "Ninguno"),
  cardio("Caminata en cinta", "Cinta"),
  cardio("Correr en cinta", "Cinta"),
  cardio("Bicicleta estática", "Bicicleta"),
  cardio("Elíptica", "Elíptica"),
];

export interface SeedResult {
  /** Exercises whose guide got at least one field backfilled in this run. */
  guidesBackfilled: number;
}

export async function seed(): Promise<SeedResult> {
  const db = getDb();
  await db
    .insert(exercises)
    .values(
      SEED_EXERCISES.map((e) => ({
        ...e,
        slug: slugify(e.name),
        incrementKg: e.incrementKg ?? 2.5,
        createdBy: "seed" as const,
      })),
    )
    .onConflictDoNothing({ target: exercises.slug });

  const guidesBackfilled = await backfillGuides();

  const existing = await db.select({ id: athleteProfile.id }).from(athleteProfile).limit(1);
  if (existing.length === 0) await db.insert(athleteProfile).values({});
  return { guidesBackfilled };
}

/**
 * Fills the guide columns of seeded exercises (matched by slug) only where they
 * are NULL, so guides the coach or the athlete saved are never overwritten.
 */
const guideColumns = {
  guideRef: exercises.guideRef,
  guideImages: exercises.guideImages,
  instructions: exercises.instructions,
  tips: exercises.tips,
  commonMistakes: exercises.commonMistakes,
} as const;

async function backfillGuides(): Promise<number> {
  const db = getDb();
  const guideBySlug = new Map(Object.entries(SEED_GUIDES).map(([name, guide]) => [slugify(name), guide]));
  const rows = await db
    .select({ id: exercises.id, slug: exercises.slug, ...guideColumns })
    .from(exercises)
    .where(inArray(exercises.slug, [...guideBySlug.keys()]));

  let updated = 0;
  for (const row of rows) {
    const seedGuide = guideBySlug.get(row.slug);
    if (!seedGuide) continue;
    const patch = guideBackfillPatch(row, seedGuide);
    if (Object.keys(patch).length === 0) continue;
    // Re-check NULL in the WHERE clause so a concurrent edit is never overwritten.
    const stillNull = (Object.keys(patch) as (keyof ExerciseGuide)[]).map((key) => isNull(guideColumns[key]));
    await db
      .update(exercises)
      .set(patch)
      .where(and(eq(exercises.id, row.id), ...stillNull));
    updated++;
  }
  return updated;
}

// Run when executed directly (`tsx src/db/seed.ts`, or the bundled `seed.mjs` in Docker).
if (process.argv[1] && /seed\.(ts|mjs)$/.test(process.argv[1])) {
  seed()
    .then(({ guidesBackfilled }) =>
      console.log(`[seed] ${SEED_EXERCISES.length} exercises ensured, ${guidesBackfilled} guides backfilled, profile ready`),
    )
    .catch((error) => {
      console.error("[seed] failed:", error);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}
