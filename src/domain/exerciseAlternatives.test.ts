import { describe, expect, it } from "vitest";
import {
  alternativeScore,
  browseCatalog,
  movementPattern,
  rankAlternatives,
  searchCatalog,
  type AlternativeCandidate,
} from "./exerciseAlternatives";
import type { ExerciseType, MuscleGroup } from "./types";

const ex = (id: string, name: string, muscleGroup: MuscleGroup, equipment: string, type: ExerciseType = "strength"): AlternativeCandidate => ({
  id,
  name,
  type,
  muscleGroup,
  equipment,
});

const catalog = [
  ex("bench", "Press de banca", "chest", "Barra"),
  ex("db-bench", "Press de banca con mancuernas", "chest", "Mancuernas"),
  ex("machine-press", "Press de pecho en máquina", "chest", "Máquina"),
  ex("pushup", "Flexiones", "chest", "Peso corporal"),
  ex("flies", "Aperturas con mancuernas", "chest", "Mancuernas"),
  ex("cable-flies", "Aperturas en polea", "chest", "Polea"),
  ex("close-grip", "Press de banca agarre cerrado", "triceps", "Barra"),
  ex("ohp", "Press militar", "shoulders", "Barra"),
  ex("squat", "Sentadilla", "legs", "Barra"),
  ex("goblet", "Sentadilla goblet", "legs", "Mancuernas"),
  ex("leg-curl", "Curl femoral", "legs", "Máquina"),
  ex("curl", "Curl con mancuernas", "biceps", "Mancuernas"),
  ex("walk", "Caminata en cinta", "cardio", "Cinta", "cardio"),
  ex("outdoor", "Caminata al aire libre", "cardio", "Ninguno", "cardio"),
  ex("bike", "Bicicleta estática", "cardio", "Bicicleta", "cardio"),
];
const byId = (id: string) => catalog.find((c) => c.id === id)!;
const rankIds = (id: string, opts: Parameters<typeof rankAlternatives>[2]) => rankAlternatives(byId(id), catalog, opts).map((c) => c.id);

describe("movementPattern", () => {
  it("detects movement families from Spanish names (specific before generic)", () => {
    expect(movementPattern("Press de banca con mancuernas")).toBe("horizontal_push");
    expect(movementPattern("Flexiones")).toBe("horizontal_push");
    expect(movementPattern("Curl femoral sentado")).toBe("knee_flexion");
    expect(movementPattern("Curl martillo")).toBe("biceps_curl");
    expect(movementPattern("Remo al mentón")).toBe("shoulder_raise");
    expect(movementPattern("Remo con barra")).toBe("horizontal_pull");
    expect(movementPattern("Jalón con brazos rectos")).toBe("straight_arm_pull");
    expect(movementPattern("Jalón al pecho")).toBe("vertical_pull");
    expect(movementPattern("Fondos en banco")).toBe("triceps_extension");
    expect(movementPattern("Elevación de piernas colgado")).toBe("core_flexion");
    expect(movementPattern("Elevación de talones")).toBe("calf_raise");
    expect(movementPattern("Ejercicio raro")).toBeNull();
  });
});

describe("rankAlternatives", () => {
  it("puts the same muscle and movement first, then the same muscle, then the same movement elsewhere", () => {
    const ranked = rankIds("bench", { equipment: null });
    expect(ranked.slice(0, 3)).toEqual(expect.arrayContaining(["db-bench", "machine-press", "pushup"]));
    expect(ranked.indexOf("flies")).toBeGreaterThan(ranked.indexOf("pushup"));
    // Same movement on another muscle group (close-grip bench) ranks after the chest options.
    expect(ranked.at(-1)).toBe("close-grip");
    // Unrelated exercises are never suggested.
    expect(ranked).not.toContain("squat");
    expect(ranked).not.toContain("ohp");
  });

  it("prefers the closest variation: shared words and equipment", () => {
    expect(rankIds("bench", { equipment: null })[0]).toBe("db-bench");
    expect(rankIds("flies", { equipment: null })[0]).toBe("cable-flies");
  });

  it("only suggests exercises doable with the athlete's equipment", () => {
    const home = rankIds("bench", { equipment: ["bodyweight", "dumbbells"] });
    expect(home).toEqual(["db-bench", "pushup", "flies"]);
    expect(home).not.toContain("machine-press");
  });

  it("keeps the same type and excludes the exercises already in the day", () => {
    expect(rankIds("walk", { equipment: null })).toEqual(expect.arrayContaining(["outdoor", "bike"]));
    expect(rankIds("walk", { equipment: null })[0]).toBe("outdoor"); // same movement first
    expect(rankIds("squat", { equipment: null, excludeIds: ["goblet"] })).toEqual(["leg-curl"]);
    expect(rankIds("squat", { equipment: null })).not.toContain("walk");
  });

  it("scores unrelated or other-type exercises as zero and honors the limit", () => {
    expect(alternativeScore(byId("bench"), byId("squat"))).toBe(0);
    expect(alternativeScore(byId("squat"), byId("walk"))).toBe(0);
    expect(rankIds("bench", { equipment: null, limit: 2 })).toHaveLength(2);
  });
});

describe("searchCatalog / browseCatalog", () => {
  it("searches every word, accent-insensitive, across name, equipment and muscle", () => {
    expect(searchCatalog(catalog, "maquina").map((c) => c.id)).toEqual(expect.arrayContaining(["machine-press", "leg-curl"]));
    expect(searchCatalog(catalog, "press mancuernas").map((c) => c.id)).toEqual(["db-bench"]);
    expect(searchCatalog(catalog, "biceps").map((c) => c.id)).toEqual(["curl"]);
    expect(searchCatalog(catalog, "sentadilla")[0]!.id).toBe("squat");
    expect(searchCatalog(catalog, "   ")).toEqual([]);
  });

  it("browses compatible exercises by muscle group order", () => {
    const list = browseCatalog(catalog, { equipment: ["bodyweight"], excludeIds: ["pushup"] }).map((c) => c.id);
    expect(list).toEqual(["outdoor"]);
    const all = browseCatalog(catalog, { equipment: null }).map((c) => c.id);
    expect(all.indexOf("bench")).toBeLessThan(all.indexOf("ohp"));
    expect(all.at(-1)).toBe("walk");
  });
});
