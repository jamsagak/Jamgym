import { describe, expect, it } from "vitest";
import {
  categoryAnchor,
  categoryArchiveError,
  categoriesForType,
  categoryTypeError,
  effectiveCategory,
  groupByCategory,
  moveInOrder,
  normalizeCategoryName,
  orderCategories,
  type CategoryLike,
} from "./exerciseCategories";

const cat = (id: string, muscleGroup: CategoryLike["muscleGroup"], sortOrder: number, extra: Partial<CategoryLike> = {}): CategoryLike => ({
  id,
  name: id,
  muscleGroup,
  sortOrder,
  isDefault: false,
  ...extra,
});

const chest = cat("chest-default", "chest", 0, { isDefault: true, name: "Pecho" });
const cardio = cat("cardio-default", "cardio", 2, { isDefault: true, name: "Cardio" });
const functional = cat("functional", "core", 1, { name: "Funcional" });
const archived = cat("old", "chest", 3, { archivedAt: new Date("2026-01-01") });
const ALL = [cardio, archived, chest, functional];

describe("category rules", () => {
  it("defaults are never archived; others only when empty", () => {
    expect(categoryArchiveError({ isDefault: true }, 0)).toMatch(/base no se pueden eliminar/);
    expect(categoryArchiveError({ isDefault: false }, 1)).toMatch(/Hay 1 ejercicio/);
    expect(categoryArchiveError({ isDefault: false }, 4)).toMatch(/Hay 4 ejercicios.*Muévelos/);
    expect(categoryArchiveError({ isDefault: false }, 0)).toBeNull();
  });

  it("cardio exercises go in cardio-based categories", () => {
    expect(categoryTypeError("cardio", { muscleGroup: "chest" })).not.toBeNull();
    expect(categoryTypeError("cardio", { muscleGroup: "cardio" })).toBeNull();
    expect(categoryTypeError("strength", { muscleGroup: "cardio" })).not.toBeNull();
    expect(categoryTypeError("strength", { muscleGroup: "legs" })).toBeNull();
    const cats = [{ muscleGroup: "chest" as const }, { muscleGroup: "cardio" as const }];
    expect(categoriesForType(cats, "strength")).toEqual([{ muscleGroup: "chest" }]);
    expect(categoriesForType(cats, "cardio")).toEqual([{ muscleGroup: "cardio" }]);
  });

  it("names are trimmed and collapsed", () => {
    expect(normalizeCategoryName("  Peso   libre ")).toBe("Peso libre");
  });

  it("defaults keep the muscle group anchors", () => {
    expect(categoryAnchor(chest)).toBe("grupo-chest");
    expect(categoryAnchor(functional)).toBe("grupo-functional");
  });
});

describe("grouping", () => {
  it("orders active categories by sort order", () => {
    expect(orderCategories(ALL).map((c) => c.id)).toEqual(["chest-default", "functional", "cardio-default"]);
  });

  it("an exercise without category (or in an archived one) shows under its muscle group's default", () => {
    expect(effectiveCategory({ categoryId: null, muscleGroup: "chest" }, ALL)?.id).toBe("chest-default");
    expect(effectiveCategory({ categoryId: "old", muscleGroup: "chest" }, ALL)?.id).toBe("chest-default");
    expect(effectiveCategory({ categoryId: "functional", muscleGroup: "core" }, ALL)?.id).toBe("functional");
    expect(effectiveCategory({ categoryId: null, muscleGroup: "legs" }, ALL)).toBeNull();
  });

  it("groups in category order and leaves empty categories out", () => {
    const groups = groupByCategory(
      [
        { id: "a", categoryId: null, muscleGroup: "chest" as const },
        { id: "b", categoryId: "functional", muscleGroup: "core" as const },
        { id: "c", categoryId: "old", muscleGroup: "chest" as const },
      ],
      ALL,
    );
    expect(groups.map((g) => [g.category.id, g.items.map((i) => i.id)])).toEqual([
      ["chest-default", ["a", "c"]],
      ["functional", ["b"]],
    ]);
  });

  it("moves one place up or down, never past the edges", () => {
    expect(moveInOrder(["a", "b", "c"], "b", "up")).toEqual(["b", "a", "c"]);
    expect(moveInOrder(["a", "b", "c"], "b", "down")).toEqual(["a", "c", "b"]);
    expect(moveInOrder(["a", "b", "c"], "a", "up")).toEqual(["a", "b", "c"]);
    expect(moveInOrder(["a", "b", "c"], "c", "down")).toEqual(["a", "b", "c"]);
    expect(moveInOrder(["a", "b"], "x", "up")).toEqual(["a", "b"]);
  });
});
