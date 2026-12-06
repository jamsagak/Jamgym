import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { exercises, type ExerciseRow } from "@/db/schema";
import { defaultIncrementKg } from "@/domain/types";
import { UserFacingError } from "../errors";
import { createExerciseSchema, type CreateExerciseInput } from "../schemas";
import { normalizeText, slugify } from "./slug";

export type CreatedBy = "seed" | "manual" | "ai";

export async function listExercises(opts: { includeArchived?: boolean } = {}): Promise<ExerciseRow[]> {
  const db = getDb();
  return db
    .select()
    .from(exercises)
    .where(opts.includeArchived ? undefined : eq(exercises.archived, false))
    .orderBy(asc(exercises.muscleGroup), asc(exercises.name));
}

export async function getExercise(id: string): Promise<ExerciseRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = getDb();
  const [row] = await db.select().from(exercises).where(eq(exercises.id, id)).limit(1);
  return row ?? null;
}

export async function requireExercise(id: string): Promise<ExerciseRow> {
  const exercise = await getExercise(id);
  if (!exercise) throw new UserFacingError("No encontré ese ejercicio.");
  return exercise;
}

/**
 * Accent-insensitive fuzzy search: exact slug match first, then substring,
 * then token overlap. The exercise list is small, so matching runs in memory.
 */
export async function findExercises(query: string, limit = 5): Promise<ExerciseRow[]> {
  const q = normalizeText(query);
  if (!q) return [];
  const tokens = q.split(/\s+/).filter((t) => t.length > 1);
  const scored = (await listExercises())
    .map((exercise) => {
      const name = normalizeText(exercise.name);
      let score = 0;
      if (exercise.slug === slugify(query)) score = 100;
      else if (name.includes(q)) score = 60 + (q.length / name.length) * 30;
      else if (q.includes(name)) score = 50;
      else {
        const hits = tokens.filter((t) => name.includes(t)).length;
        score = tokens.length ? (hits / tokens.length) * 40 : 0;
      }
      return { exercise, score };
    })
    .filter((s) => s.score >= 20)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.exercise);
}

export interface CreateExerciseResult {
  exercise: ExerciseRow;
  alreadyExisted: boolean;
}

/** Creates an exercise. If one with the same slug exists, returns it instead (and un-archives it). */
export async function createExercise(
  raw: CreateExerciseInput,
  createdBy: CreatedBy = "manual",
): Promise<CreateExerciseResult> {
  const input = createExerciseSchema.parse(raw);
  const db = getDb();
  const slug = slugify(input.name);
  if (!slug) throw new UserFacingError("El nombre del ejercicio no es válido.");

  const [existing] = await db.select().from(exercises).where(eq(exercises.slug, slug)).limit(1);
  if (existing) {
    if (existing.archived) {
      const [restored] = await db
        .update(exercises)
        .set({ archived: false })
        .where(and(eq(exercises.id, existing.id)))
        .returning();
      return { exercise: restored ?? existing, alreadyExisted: true };
    }
    return { exercise: existing, alreadyExisted: true };
  }

  const isCardio = input.type === "cardio";
  const [created] = await db
    .insert(exercises)
    .values({
      name: input.name,
      slug,
      type: input.type,
      muscleGroup: isCardio ? "cardio" : input.muscleGroup,
      equipment: input.equipment ?? "",
      repMin: input.repMin ?? (isCardio ? 1 : 8),
      repMax: input.repMax ?? (isCardio ? 1 : 12),
      targetSets: input.targetSets ?? (isCardio ? 1 : 3),
      incrementKg: input.incrementKg ?? (isCardio ? 0 : defaultIncrementKg(input.muscleGroup)),
      notes: input.notes ?? "",
      createdBy,
    })
    .returning();
  if (!created) throw new Error("Exercise insert returned no row");
  return { exercise: created, alreadyExisted: false };
}
