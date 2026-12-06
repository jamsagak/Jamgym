import { describe, expect, it } from "vitest";
import { cardioGuidance, recommendSplit, repRanges } from "./bodyMetrics";
import { buildStarterRoutine, isEquipmentCompatible, type CatalogExercise } from "./routineBuilder";
import type { MuscleGroup } from "./types";

let n = 0;
const ex = (name: string, muscleGroup: MuscleGroup, equipment: string, repMin = 8, repMax = 12): CatalogExercise => ({
  id: `id-${++n}`,
  name,
  type: muscleGroup === "cardio" ? "cardio" : "strength",
  muscleGroup,
  equipment,
  repMin,
  repMax,
});

const CATALOG: CatalogExercise[] = [
  ex("Press de banca", "chest", "Barra", 6, 10),
  ex("Aperturas en polea", "chest", "Polea", 10, 15),
  ex("Flexiones", "chest", "Peso corporal", 8, 20),
  ex("Remo con barra", "back", "Barra", 6, 10),
  ex("Jalón al pecho", "back", "Polea"),
  ex("Remo invertido", "back", "Peso corporal", 6, 15),
  ex("Press militar", "shoulders", "Barra", 6, 10),
  ex("Press de hombros con mancuernas", "shoulders", "Mancuernas"),
  ex("Curl martillo", "biceps", "Mancuernas"),
  ex("Fondos en banco", "triceps", "Peso corporal", 8, 15),
  ex("Sentadilla", "legs", "Barra", 5, 8),
  ex("Prensa", "legs", "Máquina", 10, 15),
  ex("Sentadilla goblet", "legs", "Mancuernas"),
  ex("Sentadilla con peso corporal", "legs", "Peso corporal", 10, 20),
  ex("Puente de glúteo", "glutes", "Peso corporal", 10, 20),
  ex("Plancha", "core", "Peso corporal", 30, 60),
  ex("Caminata en cinta", "cardio", "Cinta", 1, 1),
  ex("Caminata al aire libre", "cardio", "Ninguno", 1, 1),
];
const byId = new Map(CATALOG.map((e) => [e.id, e]));

describe("isEquipmentCompatible", () => {
  it("maps equipment access to equipment strings", () => {
    expect(isEquipmentCompatible("Máquina", "full_gym")).toBe(true);
    expect(isEquipmentCompatible("Polea", "basic_gym")).toBe(false);
    expect(isEquipmentCompatible("Barra", "basic_gym")).toBe(true);
    expect(isEquipmentCompatible("Cinta", "basic_gym")).toBe(true);
    expect(isEquipmentCompatible("Mancuernas", "home_dumbbells")).toBe(true);
    expect(isEquipmentCompatible("Barra", "home_dumbbells")).toBe(false);
    expect(isEquipmentCompatible("Peso corporal", "bodyweight")).toBe(true);
    expect(isEquipmentCompatible("Ninguno", "bodyweight")).toBe(true);
    expect(isEquipmentCompatible("Mancuernas", "bodyweight")).toBe(false);
  });
});

describe("buildStarterRoutine", () => {
  it("only uses the chosen weekdays and compatible equipment", () => {
    const split = recommendSplit(3, 45, "beginner");
    const routine = buildStarterRoutine({
      trainingDays: [5, 1, 3],
      split,
      reps: repRanges("general"),
      cardio: cardioGuidance("sedentary", "general"),
      equipmentAccess: "home_dumbbells",
      conservativeStart: true,
      catalog: CATALOG,
    });
    expect(routine.days.map((d) => d.dayOfWeek)).toEqual([1, 3, 5]);
    for (const day of routine.days) {
      expect(day.title).toBe("Cuerpo completo");
      const strength = day.exercises.filter((e) => byId.get(e.exerciseId)?.type === "strength");
      expect(strength.length).toBeLessThanOrEqual(split.exercisesPerSession.min);
      expect(new Set(day.exercises.map((e) => e.exerciseId)).size).toBe(day.exercises.length);
      for (const e of day.exercises) {
        expect(isEquipmentCompatible(byId.get(e.exerciseId)!.equipment, "home_dumbbells")).toBe(true);
      }
    }
    // Sedentary: cardio (walking, no treadmill at home) on the first 2 days.
    const cardioDays = routine.days.filter((d) => d.exercises.some((e) => byId.get(e.exerciseId)?.type === "cardio"));
    expect(cardioDays).toHaveLength(2);
    expect(byId.get(cardioDays[0]!.exercises.at(-1)!.exerciseId)?.name).toBe("Caminata al aire libre");
  });

  it("puts compound lifts first with the compound rep range; holds keep their own range", () => {
    const routine = buildStarterRoutine({
      trainingDays: [2, 4],
      split: recommendSplit(2, 90, "intermediate"),
      reps: repRanges("strength"),
      cardio: cardioGuidance("active", "strength"),
      equipmentAccess: "full_gym",
      conservativeStart: false,
      catalog: CATALOG,
    });
    const first = routine.days[0]!.exercises;
    expect(byId.get(first[0]!.exerciseId)?.name).toBe("Sentadilla");
    expect(first[0]).toMatchObject({ repMin: 3, repMax: 6 });
    expect(byId.get(first[1]!.exerciseId)?.name).toBe("Press de banca");
    const plank = first.find((e) => byId.get(e.exerciseId)?.name === "Plancha");
    expect(plank).toMatchObject({ repMin: 30, repMax: 60 });
    // Treadmill preferred in a gym.
    expect(byId.get(first.at(-1)!.exerciseId)?.name).toBe("Caminata en cinta");
    // Day B rotates the main leg exercise.
    expect(routine.days[1]!.exercises[0]!.exerciseId).not.toBe(first[0]!.exerciseId);
  });

  it("beginners training 5 days get cardio-and-core days", () => {
    const routine = buildStarterRoutine({
      trainingDays: [1, 2, 3, 4, 5],
      split: recommendSplit(5, 60, "beginner"),
      reps: repRanges("fat_loss"),
      cardio: cardioGuidance("light", "fat_loss"),
      equipmentAccess: "bodyweight",
      conservativeStart: true,
      catalog: CATALOG,
    });
    expect(routine.days.map((d) => d.title)).toEqual(["Torso", "Pierna", "Cardio y core", "Torso", "Pierna"]);
    for (const day of routine.days) {
      for (const e of day.exercises) expect(isEquipmentCompatible(byId.get(e.exerciseId)!.equipment, "bodyweight")).toBe(true);
    }
  });
});
