/**
 * Library categories (rules in domain/exerciseCategories.ts). Reads are for everyone (how
 * /ejercicios groups the library); every change is for admins only, checked here, and is
 * written to admin_audit_log.
 */
import { and, asc, count, eq, isNull, ne, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { adminAuditLog, exerciseCategories, exercises, type AdminAuditAction, type ExerciseCategoryRow } from "@/db/schema";
import { categoryArchiveError, moveInOrder, normalizeCategoryName, orderCategories } from "@/domain/exerciseCategories";
import type { MuscleGroup } from "@/domain/types";
import { isUniqueViolation, UserFacingError } from "../errors";
import { categoryInputSchema, categoryRenameSchema } from "../schemas";

type Actor = { id: string; isAdmin: boolean };

export const ADMIN_ONLY_LIBRARY = "Solo un administrador puede cambiar la biblioteca de ejercicios.";
export const DUPLICATE_CATEGORY = "Ya hay una categoría con ese nombre.";
const NOT_FOUND = "No encontré esa categoría.";

export function requireAdmin(actor: Actor): void {
  if (!actor.isAdmin) throw new UserFacingError(ADMIN_ONLY_LIBRARY);
}

export async function logLibraryAction(db: DbExecutor, actor: Actor, action: AdminAuditAction, details: Record<string, string | null>): Promise<void> {
  await db.insert(adminAuditLog).values({ actorUserId: actor.id, targetUserId: null, action, details });
}

/** Categories in display order (active only unless `includeArchived`). */
export async function listCategories(opts: { includeArchived?: boolean } = {}): Promise<ExerciseCategoryRow[]> {
  const rows = await getDb()
    .select()
    .from(exerciseCategories)
    .where(opts.includeArchived ? undefined : isNull(exerciseCategories.archivedAt))
    .orderBy(asc(exerciseCategories.sortOrder), asc(exerciseCategories.name));
  return rows;
}

export interface AdminCategory extends ExerciseCategoryRow {
  /** Active library exercises in it (explicitly, or by falling back to this default). */
  exerciseCount: number;
}

/** Admin list: active categories with how many active library exercises each one shows. */
export async function listCategoriesForAdmin(actor: Actor): Promise<AdminCategory[]> {
  requireAdmin(actor);
  const db = getDb();
  const [categories, counts, fallback] = await Promise.all([
    listCategories(),
    db
      .select({ categoryId: exercises.categoryId, n: count() })
      .from(exercises)
      .innerJoin(exerciseCategories, eq(exerciseCategories.id, exercises.categoryId))
      .where(and(isNull(exercises.ownerUserId), eq(exercises.archived, false), isNull(exerciseCategories.archivedAt)))
      .groupBy(exercises.categoryId),
    // Library rows without an active category show under the default of their muscle group.
    db
      .select({ muscleGroup: exercises.muscleGroup, n: count() })
      .from(exercises)
      .leftJoin(exerciseCategories, eq(exerciseCategories.id, exercises.categoryId))
      .where(and(isNull(exercises.ownerUserId), eq(exercises.archived, false), sql`(${exercises.categoryId} is null or ${exerciseCategories.archivedAt} is not null)`))
      .groupBy(exercises.muscleGroup),
  ]);
  const byId = new Map(counts.map((c) => [c.categoryId, c.n]));
  const byMuscle = new Map(fallback.map((c) => [c.muscleGroup, c.n]));
  return categories.map((c) => ({ ...c, exerciseCount: (byId.get(c.id) ?? 0) + (c.isDefault ? (byMuscle.get(c.muscleGroup) ?? 0) : 0) }));
}

export async function getCategory(id: string, db: DbExecutor = getDb()): Promise<ExerciseCategoryRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select().from(exerciseCategories).where(eq(exerciseCategories.id, id)).limit(1);
  return row ?? null;
}

/** The default category of a muscle group (the fallback of exercises without one). */
export async function defaultCategoryId(muscleGroup: MuscleGroup, db: DbExecutor = getDb()): Promise<string | null> {
  const [row] = await db
    .select({ id: exerciseCategories.id })
    .from(exerciseCategories)
    .where(and(eq(exerciseCategories.isDefault, true), eq(exerciseCategories.muscleGroup, muscleGroup)))
    .limit(1);
  return row?.id ?? null;
}

async function assertNameFree(db: DbExecutor, name: string, exceptId?: string): Promise<void> {
  const [clash] = await db
    .select({ id: exerciseCategories.id })
    .from(exerciseCategories)
    .where(
      and(
        isNull(exerciseCategories.archivedAt),
        sql`lower(${exerciseCategories.name}) = lower(${name})`,
        exceptId ? ne(exerciseCategories.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  if (clash) throw new UserFacingError(DUPLICATE_CATEGORY);
}

/** New category at the end of the list. */
export async function createCategory(actor: Actor, raw: unknown): Promise<ExerciseCategoryRow> {
  requireAdmin(actor);
  const input = categoryInputSchema.parse(raw);
  const name = normalizeCategoryName(input.name);
  const db = getDb();
  try {
    return await db.transaction(async (tx) => {
      await assertNameFree(tx, name);
      const [{ max } = { max: null }] = await tx
        .select({ max: sql<number | null>`max(${exerciseCategories.sortOrder})` })
        .from(exerciseCategories)
        .where(isNull(exerciseCategories.archivedAt));
      const [row] = await tx
        .insert(exerciseCategories)
        .values({ name, muscleGroup: input.muscleGroup, sortOrder: (max ?? -1) + 1 })
        .returning();
      if (!row) throw new Error("category insert returned no row");
      await logLibraryAction(tx, actor, "category_create", { categoryId: row.id });
      return row;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new UserFacingError(DUPLICATE_CATEGORY);
    throw error;
  }
}

/** Renames a category (defaults too). Its muscle group never changes. */
export async function renameCategory(actor: Actor, raw: unknown): Promise<ExerciseCategoryRow> {
  requireAdmin(actor);
  const input = categoryRenameSchema.parse(raw);
  const name = normalizeCategoryName(input.name);
  const db = getDb();
  try {
    return await db.transaction(async (tx) => {
      const current = await getCategory(input.id, tx);
      if (!current || current.archivedAt) throw new UserFacingError(NOT_FOUND);
      await assertNameFree(tx, name, current.id);
      const [row] = await tx.update(exerciseCategories).set({ name }).where(eq(exerciseCategories.id, current.id)).returning();
      await logLibraryAction(tx, actor, "category_update", { categoryId: current.id });
      return row ?? current;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new UserFacingError(DUPLICATE_CATEGORY);
    throw error;
  }
}

/** Moves a category one place up or down (the whole order is rewritten 0..n). */
export async function moveCategory(actor: Actor, id: string, direction: "up" | "down"): Promise<void> {
  requireAdmin(actor);
  if (direction !== "up" && direction !== "down") throw new UserFacingError("Movimiento no válido.");
  await getDb().transaction(async (tx) => {
    // One reorder at a time (two admins moving at once cannot interleave).
    await tx.execute(sql`select pg_advisory_xact_lock(7311302034)`);
    const active = orderCategories(await tx.select().from(exerciseCategories).where(isNull(exerciseCategories.archivedAt)));
    if (!active.some((c) => c.id === id)) throw new UserFacingError(NOT_FOUND);
    const order = moveInOrder(
      active.map((c) => c.id),
      id,
      direction,
    );
    for (const [index, categoryId] of order.entries()) {
      const current = active.find((c) => c.id === categoryId);
      if (current && current.sortOrder !== index) {
        await tx.update(exerciseCategories).set({ sortOrder: index }).where(eq(exerciseCategories.id, categoryId));
      }
    }
    await logLibraryAction(tx, actor, "category_update", { categoryId: id, move: direction });
  });
}

/** Active library exercises placed in a category. */
export async function countActiveExercisesIn(categoryId: string, db: DbExecutor = getDb()): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(exercises)
    .where(and(eq(exercises.categoryId, categoryId), isNull(exercises.ownerUserId), eq(exercises.archived, false)));
  return row?.n ?? 0;
}

/** Deletes (archives) a category: never a default, and only once no active library exercise uses it. */
export async function archiveCategory(actor: Actor, id: string, now: Date = new Date()): Promise<void> {
  requireAdmin(actor);
  await getDb().transaction(async (tx) => {
    const current = await getCategory(id, tx);
    if (!current || current.archivedAt) throw new UserFacingError(NOT_FOUND);
    const error = categoryArchiveError(current, await countActiveExercisesIn(current.id, tx));
    if (error) throw new UserFacingError(error);
    await tx.update(exerciseCategories).set({ archivedAt: now }).where(eq(exerciseCategories.id, current.id));
    await logLibraryAction(tx, actor, "category_archive", { categoryId: current.id });
  });
}
