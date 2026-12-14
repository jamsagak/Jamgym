/**
 * Idempotent seed: the shared exercise library (Spanish names, `owner_user_id` NULL)
 * with how-to guides, and the owner user (multi-user startup step: a fresh install
 * gets one; existing installs got it from migration 0006). Profiles are created per
 * user on first use. Run with `npm run db:seed`; it also runs on every container start.
 *
 * Guide images come from free-exercise-db (https://github.com/yuhonas/free-exercise-db),
 * public domain under the Unlicense; see seedGuides.ts.
 */
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { closeDb, getDb } from "./client";
import { exerciseCategories, exercises } from "./schema";
import { SEED_GUIDES } from "./seedGuides";
import { guideBackfillPatch, type ExerciseGuide } from "../domain/exerciseGuide";
import { inferCardioType, type CardioType } from "../domain/cardio";
import type { ExerciseType, MuscleGroup } from "../domain/types";
import { autoGuideImages } from "../server/exercises/autoGuide";
import { slugify } from "../server/exercises/slug";
import { ensureOwnerUser } from "../server/users/owner";

interface SeedExercise {
  name: string;
  type: ExerciseType;
  muscleGroup: MuscleGroup;
  equipment: string;
  repMin?: number;
  repMax?: number;
  targetSets?: number;
  incrementKg?: number;
  cardioType?: CardioType;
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
  cardioType: inferCardioType(name, equipment),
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

  // Library: machines, cables and common variations, so the coach reuses exercises
  // that already have a full Spanish guide instead of creating new ones. The starter
  // routine picks the lowest repMin first per muscle, so these ranges keep the
  // original main lifts (and beginner-friendly options) at the top of each list.
  // Chest
  strength("Press de pecho en máquina", "chest", "Máquina", { repMin: 8, repMax: 12 }),
  strength("Press inclinado en máquina", "chest", "Máquina", { repMin: 8, repMax: 12 }),
  strength("Press inclinado con barra", "chest", "Barra", { repMin: 8, repMax: 12 }),
  strength("Press de banca con mancuernas", "chest", "Mancuernas", { incrementKg: 2 }),
  strength("Aperturas con mancuernas", "chest", "Mancuernas", { repMin: 10, repMax: 15, incrementKg: 1 }),
  strength("Contractora", "chest", "Máquina", { repMin: 10, repMax: 15 }),
  // Back
  strength("Remo sentado en máquina", "back", "Máquina"),
  strength("Jalón agarre cerrado", "back", "Polea"),
  strength("Jalón con brazos rectos", "back", "Polea", { repMin: 10, repMax: 15 }),
  strength("Dominada asistida", "back", "Máquina", {
    repMin: 8,
    repMax: 12,
    incrementKg: 0,
    notes: "Con banda elástica o máquina de dominadas asistidas: progresa reduciendo la ayuda.",
  }),
  strength("Dominadas supinas", "back", "Peso corporal", { repMin: 8, repMax: 12, incrementKg: 2.5 }),
  strength("Remo con mancuernas en banco inclinado", "back", "Mancuernas", { incrementKg: 2 }),
  strength("Remo en T", "back", "Barra", { repMin: 6, repMax: 10 }),
  strength("Hiperextensiones", "back", "Máquina", { repMin: 10, repMax: 20, incrementKg: 0 }),
  strength("Encogimientos con mancuernas", "back", "Mancuernas", { repMin: 10, repMax: 15, incrementKg: 2 }),
  // Shoulders
  strength("Press de hombros en máquina", "shoulders", "Máquina", { incrementKg: 2.5 }),
  strength("Pájaros con mancuernas", "shoulders", "Mancuernas", { repMin: 12, repMax: 20, incrementKg: 1 }),
  strength("Pájaros en máquina", "shoulders", "Máquina", { repMin: 12, repMax: 20, incrementKg: 2.5 }),
  strength("Elevaciones frontales", "shoulders", "Mancuernas", { repMin: 10, repMax: 15, incrementKg: 1 }),
  strength("Remo al mentón", "shoulders", "Barra", { repMin: 10, repMax: 15, incrementKg: 2.5 }),
  strength("Press Arnold", "shoulders", "Mancuernas", { repMin: 10, repMax: 15, incrementKg: 1 }),
  // Arms
  strength("Curl en polea", "biceps", "Polea", { repMin: 10, repMax: 15, incrementKg: 1 }),
  strength("Curl predicador", "biceps", "Barra Z", { incrementKg: 1 }),
  strength("Curl concentrado", "biceps", "Mancuernas", { repMin: 10, repMax: 15, incrementKg: 1 }),
  strength("Curl inclinado con mancuernas", "biceps", "Mancuernas", { incrementKg: 1 }),
  strength("Curl con mancuernas", "biceps", "Mancuernas", { incrementKg: 1 }),
  strength("Extensión de tríceps con barra", "triceps", "Polea", { repMin: 10, repMax: 15, incrementKg: 1 }),
  strength("Extensión de tríceps sobre la cabeza", "triceps", "Mancuernas", { repMin: 10, repMax: 15, incrementKg: 1 }),
  strength("Patada de tríceps", "triceps", "Mancuernas", { repMin: 10, repMax: 15, incrementKg: 1 }),
  strength("Press de banca agarre cerrado", "triceps", "Barra", { repMin: 8, repMax: 12, incrementKg: 2.5 }),
  strength("Fondos en máquina", "triceps", "Máquina", { incrementKg: 2.5 }),
  // Legs & glutes
  strength("Sentadilla búlgara", "legs", "Mancuernas", { repMin: 10, repMax: 15, incrementKg: 2 }),
  strength("Sentadilla frontal", "legs", "Barra", { repMin: 8, repMax: 12 }),
  strength("Sentadilla hack", "legs", "Máquina", { incrementKg: 5 }),
  strength("Zancadas hacia atrás", "legs", "Mancuernas", { incrementKg: 2 }),
  strength("Step-up con mancuernas", "legs", "Mancuernas", { incrementKg: 2 }),
  strength("Curl femoral sentado", "legs", "Máquina", { repMin: 10, repMax: 15 }),
  strength("Aductores en máquina", "legs", "Máquina", { repMin: 12, repMax: 20 }),
  strength("Elevación de talones sentado", "legs", "Máquina", { repMin: 12, repMax: 20 }),
  strength("Buenos días", "legs", "Barra", { repMin: 10, repMax: 15 }),
  strength("Abductores en máquina", "glutes", "Máquina", { repMin: 12, repMax: 20 }),
  strength("Patada de glúteo en polea", "glutes", "Polea", { repMin: 12, repMax: 20, incrementKg: 1 }),
  strength("Swing con kettlebell", "glutes", "Kettlebell", { repMin: 12, repMax: 20, incrementKg: 4 }),
  strength("Puente de glúteo a una pierna", "glutes", "Peso corporal", { repMin: 10, repMax: 15, incrementKg: 0 }),
  // Core
  strength("Elevación de piernas colgado", "core", "Peso corporal", { repMin: 12, repMax: 20, incrementKg: 0 }),
  strength("Elevación de piernas acostado", "core", "Peso corporal", { repMin: 12, repMax: 20, incrementKg: 0 }),
  strength("Crunch abdominal", "core", "Peso corporal", { repMin: 12, repMax: 25, incrementKg: 0 }),
  strength("Crunch inverso", "core", "Peso corporal", { repMin: 12, repMax: 20, incrementKg: 0 }),
  strength("Plancha lateral", "core", "Peso corporal", {
    repMin: 20,
    repMax: 45,
    incrementKg: 0,
    notes: "Las repeticiones representan segundos por lado.",
  }),
  strength("Rueda abdominal", "core", "Rueda abdominal", { repMin: 10, repMax: 15, incrementKg: 0 }),
  strength("Giros rusos", "core", "Peso corporal", { repMin: 12, repMax: 20, incrementKg: 0 }),
  strength("Pallof press", "core", "Polea", { repMin: 10, repMax: 15, incrementKg: 1 }),
  // Cardio
  cardio("Remo ergómetro", "Remo"),
  cardio("Saltar la cuerda", "Cuerda"),
  cardio("Escaladora", "Máquina"),
];

export interface SeedResult {
  /** Exercises whose guide got at least one field backfilled in this run. */
  guidesBackfilled: number;
  /** Exercises without images that got illustrations from the automatic matcher. */
  imagesMatched: number;
  /** Names of exercises still without images (no confident match). */
  imagesUnmatched: string[];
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
    .onConflictDoNothing({ target: exercises.slug, where: isNull(exercises.ownerUserId) });

  await assignDefaultCategories();
  const guidesBackfilled = await backfillGuides();
  const { matched: imagesMatched, unmatched: imagesUnmatched } = await backfillGuideImages();

  await ensureOwnerUser(db);
  return { guidesBackfilled, imagesMatched, imagesUnmatched };
}

/**
 * Library exercises without a category (seed rows added after migration 0034) go to the
 * default category of their muscle group. Never moves an exercise an admin placed.
 */
async function assignDefaultCategories(): Promise<void> {
  await getDb()
    .update(exercises)
    .set({
      categoryId: sql`(select ${exerciseCategories.id} from ${exerciseCategories} where ${exerciseCategories.isDefault} and ${exerciseCategories.muscleGroup} = ${exercises.muscleGroup})`,
    })
    .where(and(isNull(exercises.ownerUserId), isNull(exercises.categoryId)));
}

/**
 * Fills the guide columns of seeded exercises (matched by slug) only where they
 * are NULL, so guides the coach or the athlete saved are never overwritten. Rows edited in
 * the admin panel (admin_edited_at) are never touched: what an admin cleared stays cleared.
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
    .where(and(isNull(exercises.ownerUserId), isNull(exercises.adminEditedAt), inArray(exercises.slug, [...guideBySlug.keys()])));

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
      .where(and(eq(exercises.id, row.id), isNull(exercises.adminEditedAt), ...stillNull));
    updated++;
  }
  return updated;
}

const noImages = or(isNull(exercises.guideImages), sql`cardinality(${exercises.guideImages}) = 0`);

/**
 * Gives illustrations to every exercise that has none (created by the athlete or the
 * coach before guides existed, or without a catalog match), using the offline matcher.
 * Never overwrites: only NULL/empty images are filled, and a stored guideRef is kept
 * (its own images are used, or the exercise is left alone). Rows edited in the admin panel
 * are left alone (an admin's choice, e.g. an uploaded demo instead of illustrations).
 */
async function backfillGuideImages(): Promise<{ matched: number; unmatched: string[] }> {
  const db = getDb();
  const rows = await db
    .select({
      id: exercises.id,
      name: exercises.name,
      type: exercises.type,
      muscleGroup: exercises.muscleGroup,
      equipment: exercises.equipment,
      guideRef: exercises.guideRef,
    })
    .from(exercises)
    .where(and(noImages, isNull(exercises.adminEditedAt)));

  let matched = 0;
  const unmatched: string[] = [];
  for (const row of rows) {
    const auto = autoGuideImages(row);
    if (!auto) {
      unmatched.push(row.name);
      continue;
    }
    // Re-check in the WHERE clause so a concurrent edit is never overwritten.
    const updated = await db
      .update(exercises)
      .set({ guideRef: auto.guideRef, guideImages: auto.guideImages })
      .where(
        and(
          eq(exercises.id, row.id),
          noImages,
          isNull(exercises.adminEditedAt),
          or(isNull(exercises.guideRef), eq(exercises.guideRef, auto.guideRef)),
        ),
      )
      .returning({ id: exercises.id });
    if (updated.length) matched++;
  }
  return { matched, unmatched };
}

// Run when executed directly (`tsx src/db/seed.ts`, or the bundled `seed.mjs` in Docker).
if (process.argv[1] && /seed\.(ts|mjs)$/.test(process.argv[1])) {
  seed()
    .then(({ guidesBackfilled, imagesMatched, imagesUnmatched }) => {
      console.log(`[seed] ${SEED_EXERCISES.length} exercises ensured, ${guidesBackfilled} guides backfilled, owner user ready`);
      const names = imagesUnmatched.length ? ` (${imagesUnmatched.join(", ")})` : "";
      console.log(`[seed] guide images auto-matched: ${imagesMatched} matched, ${imagesUnmatched.length} unmatched${names}`);
    })
    .catch((error) => {
      console.error("[seed] failed:", error);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}
