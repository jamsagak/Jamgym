/**
 * Categories of the exercise library (how /ejercicios groups it). Pure TypeScript.
 *
 * Every category has a base muscle group, the key stats, XP and drills keep using: an exercise
 * placed in a category takes its muscle group. The nine defaults (one per muscle group) are the
 * fallback of exercises without a category (people's own exercises, new seed rows) and can be
 * renamed but never deleted. Deleting another category archives it, and only once no active
 * library exercise uses it.
 */
import { MUSCLE_GROUPS, type MuscleGroup } from "./types";

export interface CategoryLike {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  sortOrder: number;
  isDefault: boolean;
  archivedAt?: Date | string | null;
}

export const CATEGORY_NAME_MAX = 40;

/** Trimmed, inner whitespace collapsed. */
export const normalizeCategoryName = (name: string): string => name.trim().replace(/\s+/g, " ");

/** Why a category cannot be archived, or null when it can. */
export function categoryArchiveError(category: { isDefault: boolean }, activeExercises: number): string | null {
  if (category.isDefault) {
    return "Las categorías base no se pueden eliminar: son las que usan los ejercicios sin categoría. Puedes cambiarles el nombre.";
  }
  if (activeExercises > 0) {
    return activeExercises === 1
      ? "Hay 1 ejercicio en esta categoría. Muévelo a otra categoría antes de eliminarla."
      : `Hay ${activeExercises} ejercicios en esta categoría. Muévelos a otra categoría antes de eliminarla.`;
  }
  return null;
}

/**
 * Why a type and a category do not fit together, or null. Cardio exercises go in a cardio-based
 * category and strength exercises never do (the category sets the muscle group, and a strength
 * lift keyed as "cardio" would send its XP and drills to the cardio skill).
 */
export function categoryTypeError(type: "strength" | "cardio", category: { muscleGroup: MuscleGroup }): string | null {
  if (type === "cardio" && category.muscleGroup !== "cardio") return "Un ejercicio de cardio va en una categoría de cardio.";
  if (type === "strength" && category.muscleGroup === "cardio") return "Un ejercicio de fuerza no va en una categoría de cardio.";
  return null;
}

/** Categories an exercise of `type` can go in (see categoryTypeError). */
export const categoriesForType = <T extends { muscleGroup: MuscleGroup }>(categories: readonly T[], type: "strength" | "cardio"): T[] =>
  categories.filter((c) => categoryTypeError(type, c) === null);

/**
 * The URL fragment of a category's section on /ejercicios: defaults keep the muscle group
 * anchors (#grupo-chest…) links already use; the rest use their id.
 */
export const categoryAnchor = (category: Pick<CategoryLike, "id" | "isDefault" | "muscleGroup">): string =>
  `grupo-${category.isDefault ? category.muscleGroup : category.id}`;

const isActive = (c: CategoryLike) => !c.archivedAt;

/** Active categories in display order (sort order, then name). */
export function orderCategories<T extends CategoryLike>(categories: readonly T[]): T[] {
  return categories.filter(isActive).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "es"));
}

/**
 * The category an exercise shows under: its own when active, else the default of its muscle
 * group (null only if that default is missing, which the migration prevents).
 */
export function effectiveCategory<T extends CategoryLike>(
  exercise: { categoryId?: string | null; muscleGroup: MuscleGroup },
  categories: readonly T[],
): T | null {
  const own = exercise.categoryId ? categories.find((c) => c.id === exercise.categoryId && isActive(c)) : undefined;
  return own ?? categories.find((c) => c.isDefault && c.muscleGroup === exercise.muscleGroup) ?? null;
}

/** Exercises grouped by effective category, in category order; empty categories are left out. */
export function groupByCategory<T extends { categoryId?: string | null; muscleGroup: MuscleGroup }, C extends CategoryLike>(
  exercises: readonly T[],
  categories: readonly C[],
): { category: C; items: T[] }[] {
  const ordered = orderCategories(categories);
  const groups = new Map<string, T[]>(ordered.map((c) => [c.id, []]));
  for (const exercise of exercises) {
    const category = effectiveCategory(exercise, categories);
    if (category) groups.get(category.id)?.push(exercise);
  }
  return ordered.map((category) => ({ category, items: groups.get(category.id) ?? [] })).filter((g) => g.items.length > 0);
}

/** `ids` with `id` moved one place up or down (unchanged at the edges or when missing). */
export function moveInOrder(ids: readonly string[], id: string, direction: "up" | "down"): string[] {
  const next = [...ids];
  const from = next.indexOf(id);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/** Muscle groups an admin can base a category on, in the app's order. */
export const CATEGORY_MUSCLE_GROUPS: readonly MuscleGroup[] = MUSCLE_GROUPS;
