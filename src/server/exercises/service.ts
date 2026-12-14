import { and, asc, eq, isNotNull, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { exercises, type ExerciseRow } from "@/db/schema";
import { inferCardioType } from "@/domain/cardio";
import { imagesBelongToRef, type ExerciseGuide } from "@/domain/exerciseGuide";
import { exerciseThumbnail } from "@/domain/exerciseMedia";
import { defaultIncrementKg } from "@/domain/types";
import { UserFacingError } from "../errors";
import {
  createExerciseSchema,
  updateExerciseGuideSchema,
  type CreateExerciseInput,
  type UpdateExerciseGuideInput,
} from "../schemas";
import { autoGuideImages } from "./autoGuide";
import { exerciseMediaColumns } from "./media";
import { normalizeText, slugify } from "./slug";
import { exerciseVisibleTo } from "./visibility";

export type CreatedBy = "seed" | "manual" | "ai";

/** The global library plus the user's own exercises. */
export async function listExercises(userId: string, opts: { includeArchived?: boolean } = {}): Promise<ExerciseRow[]> {
  const db = getDb();
  return db
    .select()
    .from(exercises)
    .where(and(exerciseVisibleTo(userId), opts.includeArchived ? undefined : eq(exercises.archived, false)))
    .orderBy(asc(exercises.muscleGroup), asc(exercises.name));
}

/** /ejercicios: the visible, non-archived exercises with their category and list thumbnail. */
export async function listExerciseCatalog(userId: string): Promise<
  { id: string; name: string; type: ExerciseRow["type"]; muscleGroup: ExerciseRow["muscleGroup"]; equipment: string; categoryId: string | null; thumbnail: string | null }[]
> {
  const rows = await getDb()
    .select({
      id: exercises.id,
      name: exercises.name,
      type: exercises.type,
      muscleGroup: exercises.muscleGroup,
      equipment: exercises.equipment,
      categoryId: exercises.categoryId,
      ...exerciseMediaColumns,
    })
    .from(exercises)
    .where(and(exerciseVisibleTo(userId), eq(exercises.archived, false)))
    .orderBy(asc(exercises.name));
  return rows.map(({ guideImages, mediaId, mediaKind, posterMediaId, ...row }) => ({
    ...row,
    thumbnail: exerciseThumbnail({ guideImages, mediaId, mediaKind, posterMediaId }),
  }));
}

/** A global exercise or one of the user's own; null for anyone else's. */
export async function getExercise(userId: string, id: string): Promise<ExerciseRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = getDb();
  const [row] = await db
    .select()
    .from(exercises)
    .where(and(eq(exercises.id, id), exerciseVisibleTo(userId)))
    .limit(1);
  return row ?? null;
}

export async function requireExercise(userId: string, id: string): Promise<ExerciseRow> {
  const exercise = await getExercise(userId, id);
  if (!exercise) throw new UserFacingError("No encontré ese ejercicio.");
  return exercise;
}

/**
 * Accent-insensitive fuzzy search: exact slug match first, then substring,
 * then token overlap. The exercise list is small, so matching runs in memory.
 */
export async function findExercises(userId: string, query: string, limit = 5): Promise<ExerciseRow[]> {
  const q = normalizeText(query);
  if (!q) return [];
  const tokens = q.split(/\s+/).filter((t) => t.length > 1);
  const scored = (await listExercises(userId))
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

/**
 * Creates an exercise owned by the user. If a visible one (global or own) has the same
 * slug, returns it instead (un-archiving it when it is the user's own).
 */
export async function createExercise(
  userId: string,
  raw: CreateExerciseInput,
  createdBy: CreatedBy = "manual",
): Promise<CreateExerciseResult> {
  const input = createExerciseSchema.parse(raw);
  const db = getDb();
  const slug = slugify(input.name);
  if (!slug) throw new UserFacingError("El nombre del ejercicio no es válido.");

  const [existing] = await db
    .select()
    .from(exercises)
    // A library exercise an admin archived is not offered again: the person gets their own.
    .where(and(eq(exercises.slug, slug), exerciseVisibleTo(userId), or(eq(exercises.archived, false), isNotNull(exercises.ownerUserId))))
    .orderBy(asc(exercises.ownerUserId))
    .limit(1);
  if (existing) {
    if (existing.archived && existing.ownerUserId === userId) {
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
  const muscleGroup = isCardio ? "cardio" : input.muscleGroup;
  const equipment = input.equipment ?? "";
  // No illustrations given (manual form, or the coach skipped them): attach a confident
  // catalog match automatically. Spanish instructions are left as provided.
  const auto = input.guideImages?.length
    ? null
    : autoGuideImages({ name: input.name, equipment, muscleGroup, type: input.type, guideRef: input.guideRef });
  const [created] = await db
    .insert(exercises)
    .values({
      ownerUserId: userId,
      name: input.name,
      slug,
      type: input.type,
      muscleGroup,
      equipment,
      repMin: input.repMin ?? (isCardio ? 1 : 8),
      repMax: input.repMax ?? (isCardio ? 1 : 12),
      targetSets: input.targetSets ?? (isCardio ? 1 : 3),
      incrementKg: input.incrementKg ?? (isCardio ? 0 : defaultIncrementKg(input.muscleGroup)),
      cardioType: isCardio ? (input.cardioType ?? inferCardioType(input.name, equipment)) : null,
      notes: input.notes ?? "",
      createdBy,
      guideRef: input.guideRef ?? auto?.guideRef ?? null,
      guideImages: input.guideImages?.length ? input.guideImages : (auto?.guideImages ?? null),
      instructions: input.instructions?.length ? input.instructions : null,
      tips: input.tips?.length ? input.tips : null,
      commonMistakes: input.commonMistakes?.length ? input.commonMistakes : null,
    })
    .returning();
  if (!created) throw new Error("Exercise insert returned no row");
  return { exercise: created, alreadyExisted: false };
}

export interface ExerciseGuideView extends ExerciseGuide {
  exerciseId: string;
  name: string;
}

export const guideOf = (e: ExerciseRow): ExerciseGuide => ({
  guideRef: e.guideRef,
  guideImages: e.guideImages,
  instructions: e.instructions,
  tips: e.tips,
  commonMistakes: e.commonMistakes,
});

export async function getExerciseGuide(userId: string, exerciseId: string): Promise<ExerciseGuideView> {
  const exercise = await requireExercise(userId, exerciseId);
  return { exerciseId: exercise.id, name: exercise.name, ...guideOf(exercise) };
}

/**
 * Sets the how-to guide fields that are present in the input (null clears one).
 * Images always belong to the stored guideRef: changing the ref without new
 * images drops the old ones. Users edit their own exercises; the shared library only
 * with `canEditGlobal` (admins), since every user sees it.
 */
export async function updateExerciseGuide(
  userId: string,
  raw: UpdateExerciseGuideInput,
  opts: {
    canEditGlobal?: boolean;
    /** The coach: a shared exercise's guide changes only with `confirmGlobalEdit` (the admin said yes). */
    confirmGlobal?: boolean;
  } = {},
): Promise<ExerciseGuideView> {
  const input = updateExerciseGuideSchema.parse(raw);
  const existing = await requireExercise(userId, input.exerciseId);
  if (existing.ownerUserId === null && !opts.canEditGlobal) {
    throw new UserFacingError("Ese ejercicio es de la biblioteca compartida: solo un administrador puede cambiar su guía.");
  }
  if (existing.ownerUserId === null && opts.confirmGlobal && input.confirmGlobalEdit !== true) {
    throw new UserFacingError(
      `"${existing.name}" es de la biblioteca compartida: su guía la ven todos los socios. Pregunta si quiere cambiarla para todos y repite el cambio con confirmGlobalEdit solo después de un sí explícito.`,
    );
  }

  const emptyToNull = (list: string[] | null | undefined) => (list === undefined ? undefined : list?.length ? list : null);
  const patch: Partial<ExerciseGuide> = {
    guideRef: input.guideRef,
    guideImages: emptyToNull(input.guideImages),
    instructions: emptyToNull(input.instructions),
    tips: emptyToNull(input.tips),
    commonMistakes: emptyToNull(input.commonMistakes),
  };
  for (const key of Object.keys(patch) as (keyof ExerciseGuide)[]) {
    if (patch[key] === undefined) delete patch[key];
  }
  if (Object.keys(patch).length === 0) throw new UserFacingError("No hay cambios en la guía.");

  const nextRef = patch.guideRef !== undefined ? patch.guideRef : existing.guideRef;
  const nextImages = patch.guideImages !== undefined ? patch.guideImages : existing.guideImages;
  if (nextImages?.length && !imagesBelongToRef(nextRef, nextImages)) {
    if (patch.guideImages !== undefined) {
      throw new UserFacingError("Las imágenes deben pertenecer a la misma entrada de free-exercise-db (guideRef).");
    }
    patch.guideImages = null;
  }

  const db = getDb();
  // An admin's change to a shared exercise's guide is final: the seed never backfills it again.
  const stamp = existing.ownerUserId === null ? { adminEditedAt: new Date() } : {};
  const [updated] = await db
    .update(exercises)
    .set({ ...patch, ...stamp })
    .where(eq(exercises.id, existing.id))
    .returning();
  if (!updated) throw new Error("Exercise guide update returned no row");
  return { exerciseId: updated.id, name: updated.name, ...guideOf(updated) };
}
