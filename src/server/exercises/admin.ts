/**
 * The shared exercise library from the admin panel (Perfil → Administración → Ejercicios):
 * list, create, edit, archive and restore library exercises (`owner_user_id` NULL). Admins only,
 * checked here; every change is written to admin_audit_log and stamps `admin_edited_at`, so the
 * seed never backfills what an admin set (or cleared).
 *
 * Rules:
 * - the slug never changes (Google Health sync and the seed find library rows by slug); a new
 *   exercise gets a unique one;
 * - "deleting" archives: routines, logs and achievements keep pointing at the row, it only
 *   disappears from /ejercicios and the pickers;
 * - the category sets the muscle group (stats and XP stay consistent);
 * - the type (strength / cardio) only changes while nobody has logged the exercise;
 * - the cardio exercises Google Health sync imports into (CARDIO_TYPE_TO_SLUG) keep their type
 *   and cardio type: every synced session of that activity depends on them.
 */
import { and, asc, count, eq, isNull, ne, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { cardioLogs, exerciseCategories, exercises, routines, strengthSets, type ExerciseRow } from "@/db/schema";
import { inferCardioType } from "@/domain/cardio";
import { categoryTypeError, effectiveCategory } from "@/domain/exerciseCategories";
import { exerciseThumbnail, resolveExerciseMedia, type ExerciseDisplayMedia, type MediaKind } from "@/domain/exerciseMedia";
import { CARDIO_TYPE_TO_SLUG } from "@/domain/health";
import { isUniqueViolation, UserFacingError } from "../errors";
import { adminExerciseSchema } from "../schemas";
import { autoGuideImages } from "./autoGuide";
import { defaultCategoryId, getCategory, listCategories, logLibraryAction, requireAdmin } from "./categories";
import { cleanupOrphanMedia, deleteMediaIfUnused, exerciseMediaColumns, mediaIdsOf, mediaKinds } from "./media";
import { normalizeText, slugify } from "./slug";

type Actor = { id: string; isAdmin: boolean };

const NOT_FOUND = "No encontré ese ejercicio de la biblioteca.";
const DUPLICATE_NAME = "Ya hay un ejercicio con ese nombre en la biblioteca.";
export const TYPE_LOCKED = "Ya hay entrenamientos registrados con este ejercicio: no se puede cambiar entre fuerza y cardio.";
export const SYNC_LOCKED = "La sincronización con Google Health usa este ejercicio: no se puede cambiar su tipo ni su tipo de cardio.";

/** Library slugs Google Health sync imports watch workouts into. */
const SYNC_SLUGS = new Set(Object.values(CARDIO_TYPE_TO_SLUG));
export const isSyncTarget = (slug: string): boolean => SYNC_SLUGS.has(slug);

export interface AdminExerciseListItem {
  id: string;
  name: string;
  type: "strength" | "cardio";
  equipment: string;
  archived: boolean;
  categoryId: string | null;
  categoryName: string;
  thumbnail: string | null;
}

/** Library exercises for the admin list: search (accent-insensitive), category and archived filters. */
export async function listLibraryExercisesForAdmin(
  actor: Actor,
  opts: { query?: string; categoryId?: string | null; archived?: boolean } = {},
): Promise<AdminExerciseListItem[]> {
  requireAdmin(actor);
  const [rows, categories] = await Promise.all([
    getDb()
      .select({
        id: exercises.id,
        name: exercises.name,
        type: exercises.type,
        equipment: exercises.equipment,
        archived: exercises.archived,
        categoryId: exercises.categoryId,
        muscleGroup: exercises.muscleGroup,
        ...exerciseMediaColumns,
      })
      .from(exercises)
      .where(and(isNull(exercises.ownerUserId), eq(exercises.archived, opts.archived ?? false)))
      .orderBy(asc(exercises.name)),
    listCategories({ includeArchived: true }),
  ]);
  const q = normalizeText(opts.query ?? "");
  return rows
    .map((row) => {
      const category = effectiveCategory(row, categories);
      return {
        id: row.id,
        name: row.name,
        type: row.type,
        equipment: row.equipment,
        archived: row.archived,
        categoryId: category?.id ?? null,
        categoryName: category?.name ?? "Sin categoría",
        thumbnail: exerciseThumbnail(row),
      };
    })
    .filter((item) => (!q || normalizeText(item.name).includes(q)) && (!opts.categoryId || item.categoryId === opts.categoryId));
}

export interface AdminExerciseDetail {
  exercise: ExerciseRow;
  /** Effective category (the default of its muscle group when it has none). */
  categoryId: string | null;
  mediaKind: MediaKind | null;
  posterKind: MediaKind | null;
  display: ExerciseDisplayMedia;
  /** Someone logged it: the type cannot change. */
  hasLogs: boolean;
  /** Google Health sync imports into it: type and cardio type cannot change. */
  syncLocked: boolean;
  /** Active routines that include it now (best effort; shown before archiving). */
  activeRoutines: number;
}

async function requireLibraryExercise(db: DbExecutor, id: string): Promise<ExerciseRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new UserFacingError(NOT_FOUND);
  const [row] = await db
    .select()
    .from(exercises)
    .where(and(eq(exercises.id, id), isNull(exercises.ownerUserId)))
    .limit(1);
  if (!row) throw new UserFacingError(NOT_FOUND);
  return row;
}

/** True when any strength set or cardio log points at the exercise. */
export async function exerciseHasLogs(id: string, db: DbExecutor = getDb()): Promise<boolean> {
  const [row] = await db.execute<{ used: boolean }>(
    sql`select (exists (select 1 from ${strengthSets} where ${strengthSets.exerciseId} = ${id}) or exists (select 1 from ${cardioLogs} where ${cardioLogs.exerciseId} = ${id})) as used`,
  );
  return Boolean(row?.used);
}

/** Active routines whose days include the exercise (jsonb containment; best effort). */
export async function countActiveRoutinesWith(id: string, db: DbExecutor = getDb()): Promise<number> {
  const needle = JSON.stringify([{ exercises: [{ exerciseId: id }] }]);
  const [row] = await db
    .select({ n: count() })
    .from(routines)
    .where(and(eq(routines.active, true), isNull(routines.archivedAt), sql`${routines.days} @> ${needle}::jsonb`));
  return row?.n ?? 0;
}

export async function getLibraryExerciseForAdmin(actor: Actor, id: string): Promise<AdminExerciseDetail> {
  requireAdmin(actor);
  const db = getDb();
  const exercise = await requireLibraryExercise(db, id);
  const [kinds, hasLogs, activeRoutines, categories] = await Promise.all([
    mediaKinds(mediaIdsOf(exercise)),
    exerciseHasLogs(exercise.id, db),
    countActiveRoutinesWith(exercise.id, db),
    listCategories({ includeArchived: true }),
  ]);
  const mediaKind = exercise.mediaId ? (kinds.get(exercise.mediaId) ?? null) : null;
  return {
    exercise,
    categoryId: effectiveCategory(exercise, categories)?.id ?? null,
    mediaKind,
    posterKind: exercise.posterMediaId ? (kinds.get(exercise.posterMediaId) ?? null) : null,
    display: resolveExerciseMedia({ guideImages: exercise.guideImages, mediaId: exercise.mediaId, mediaKind, posterMediaId: exercise.posterMediaId }),
    hasLogs,
    syncLocked: isSyncTarget(exercise.slug),
    activeRoutines,
  };
}

/** A library slug for `name` no library row uses yet ("press-banca", "press-banca-2"…). */
async function uniqueLibrarySlug(db: DbExecutor, name: string): Promise<string> {
  const base = slugify(name);
  if (!base) throw new UserFacingError("El nombre del ejercicio no es válido.");
  const taken = new Set(
    (
      await db
        .select({ slug: exercises.slug })
        .from(exercises)
        .where(and(isNull(exercises.ownerUserId), sql`(${exercises.slug} = ${base} or ${exercises.slug} like ${`${base}-%`})`))
    ).map((r) => r.slug),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  }
}

async function assertNameFree(db: DbExecutor, name: string, exceptId?: string): Promise<void> {
  const [clash] = await db
    .select({ archived: exercises.archived })
    .from(exercises)
    .where(and(isNull(exercises.ownerUserId), sql`lower(${exercises.name}) = lower(${name})`, exceptId ? ne(exercises.id, exceptId) : undefined))
    .limit(1);
  if (clash) {
    throw new UserFacingError(
      clash.archived ? "Ya hay un ejercicio archivado con ese nombre. Restáuralo desde los archivados en vez de crear otro." : DUPLICATE_NAME,
    );
  }
}

/**
 * Runs a library write, turning a unique violation into the friendly duplicate-name error: two
 * admins saving the same name at once both pass assertNameFree, and the library slug index
 * refuses the second insert.
 */
async function friendlyDuplicates<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error)) throw new UserFacingError(DUPLICATE_NAME);
    throw error;
  }
}

/** The validated values to write (shared by create and edit). */
async function prepare(db: DbExecutor, raw: unknown, current: ExerciseRow | null) {
  const input = adminExerciseSchema.parse(raw);
  const category = await getCategory(input.categoryId, db);
  // An archived category can stay on an exercise that already had it, never be chosen anew.
  if (!category || (category.archivedAt && category.id !== current?.categoryId)) throw new UserFacingError("Elige una categoría de la lista.");
  const typeError = categoryTypeError(input.type, category);
  if (typeError) throw new UserFacingError(typeError);

  const kinds = await mediaKinds([input.mediaId, input.posterMediaId].filter((id): id is string => !!id), db);
  const mediaKind = input.mediaId ? kinds.get(input.mediaId.toLowerCase()) : undefined;
  if (input.mediaId && !mediaKind) throw new UserFacingError("No encontré el archivo subido. Súbelo de nuevo.");
  let posterMediaId = mediaKind === "video" ? (input.posterMediaId?.toLowerCase() ?? null) : null;
  if (posterMediaId) {
    const posterKind = kinds.get(posterMediaId);
    if (!posterKind) throw new UserFacingError("No encontré la portada subida. Súbela de nuevo.");
    if (posterKind === "video") posterMediaId = null;
  }

  const isCardio = input.type === "cardio";
  return {
    name: input.name,
    type: input.type,
    categoryId: category.id,
    muscleGroup: category.muscleGroup,
    equipment: input.equipment,
    repMin: isCardio ? 1 : input.repMin,
    repMax: isCardio ? 1 : input.repMax,
    targetSets: isCardio ? 1 : input.targetSets,
    incrementKg: isCardio ? 0 : input.incrementKg,
    cardioType: isCardio ? (input.cardioType ?? inferCardioType(input.name, input.equipment)) : null,
    notes: input.notes,
    // Saved as given: an empty list stays empty (never NULL, which the seed would refill).
    instructions: input.instructions,
    tips: input.tips,
    commonMistakes: input.commonMistakes,
    mediaId: input.mediaId?.toLowerCase() ?? null,
    posterMediaId,
  };
}

/** Best effort: files of replaced demos, and uploads nobody saved for a day. Never fails the save. */
async function cleanupMedia(replaced: string[], now: Date): Promise<void> {
  try {
    await deleteMediaIfUnused(replaced);
    await cleanupOrphanMedia(now);
  } catch (error) {
    console.error("[exercise-media] cleanup failed", error);
  }
}

/** A new library exercise (created_by "manual", unique slug, guide illustrations matched when possible). */
export async function createLibraryExercise(actor: Actor, raw: unknown, now: Date = new Date()): Promise<ExerciseRow> {
  requireAdmin(actor);
  const db = getDb();
  const created = await friendlyDuplicates(() =>
    db.transaction(async (tx) => {
      const values = await prepare(tx, raw, null);
      await assertNameFree(tx, values.name);
      const slug = await uniqueLibrarySlug(tx, values.name);
      const auto = autoGuideImages({ name: values.name, equipment: values.equipment, muscleGroup: values.muscleGroup, type: values.type });
      const [row] = await tx
        .insert(exercises)
        .values({
          ...values,
          ownerUserId: null,
          slug,
          createdBy: "manual",
          guideRef: auto?.guideRef ?? null,
          guideImages: auto?.guideImages ?? null,
          adminEditedAt: now,
        })
        .returning();
      if (!row) throw new Error("exercise insert returned no row");
      await logLibraryAction(tx, actor, "exercise_create", { exerciseId: row.id });
      return row;
    }),
  );
  await cleanupMedia([], now);
  return created;
}

/** Saves the admin form over a library exercise. The slug never changes. */
export async function updateLibraryExercise(actor: Actor, id: string, raw: unknown, now: Date = new Date()): Promise<ExerciseRow> {
  requireAdmin(actor);
  const db = getDb();
  const { updated, replaced } = await friendlyDuplicates(() =>
    db.transaction(async (tx) => {
      const current = await requireLibraryExercise(tx, id);
      const values = await prepare(tx, raw, current);
      if (isSyncTarget(current.slug)) {
        if (values.type !== current.type) throw new UserFacingError(SYNC_LOCKED);
        // Speed and incline tracking of synced sessions follow the cardio type: it stays as it is.
        values.cardioType = current.cardioType;
      }
      if (values.type !== current.type && (await exerciseHasLogs(current.id, tx))) throw new UserFacingError(TYPE_LOCKED);
      await assertNameFree(tx, values.name, current.id);
      const [row] = await tx
        .update(exercises)
        .set({ ...values, adminEditedAt: now })
        .where(eq(exercises.id, current.id))
        .returning();
      if (!row) throw new Error("exercise update returned no row");
      await logLibraryAction(tx, actor, "exercise_update", { exerciseId: row.id });
      const kept = new Set(mediaIdsOf(row));
      return { updated: row, replaced: mediaIdsOf(current).filter((m) => !kept.has(m)) };
    }),
  );
  await cleanupMedia(replaced, now);
  return updated;
}

/** "Deletes" a library exercise: archived, so routines, logs and history keep working. */
export async function archiveLibraryExercise(actor: Actor, id: string, now: Date = new Date()): Promise<void> {
  requireAdmin(actor);
  await getDb().transaction(async (tx) => {
    const current = await requireLibraryExercise(tx, id);
    if (current.archived) return;
    await tx.update(exercises).set({ archived: true, adminEditedAt: now }).where(eq(exercises.id, current.id));
    await logLibraryAction(tx, actor, "exercise_archive", { exerciseId: current.id });
  });
}

/** Brings an archived library exercise back (to its muscle group's default when its category was deleted). */
export async function restoreLibraryExercise(actor: Actor, id: string, now: Date = new Date()): Promise<void> {
  requireAdmin(actor);
  await getDb().transaction(async (tx) => {
    const current = await requireLibraryExercise(tx, id);
    if (!current.archived) return;
    const [{ archived } = { archived: false }] = current.categoryId
      ? await tx
          .select({ archived: sql<boolean>`${exerciseCategories.archivedAt} is not null` })
          .from(exerciseCategories)
          .where(eq(exerciseCategories.id, current.categoryId))
      : [];
    const categoryId = !current.categoryId || archived ? await defaultCategoryId(current.muscleGroup, tx) : current.categoryId;
    await tx.update(exercises).set({ archived: false, categoryId, adminEditedAt: now }).where(eq(exercises.id, current.id));
    await logLibraryAction(tx, actor, "exercise_restore", { exerciseId: current.id });
  });
}
