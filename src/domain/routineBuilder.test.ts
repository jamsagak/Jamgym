import { describe, expect, it } from "vitest";
import { cardioGuidance, recommendSplit, repRanges } from "./bodyMetrics";
import { isAvailableWithEquipment } from "./equipment";
import { buildStarterRoutine, isEquipmentCompatible, spreadTrainingDays, type CatalogExercise } from "./routineBuilder";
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
  ex("Swing con kettlebell", "glutes", "Kettlebell", 12, 20),
  ex("Curl femoral", "legs", "Máquina", 10, 15),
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

  it("strength as a secondary goal: the first compound of each day uses the strength range", () => {
    const input = {
      trainingDays: [1, 3, 5],
      split: recommendSplit(3, 60, "intermediate"),
      cardio: cardioGuidance("active", "hypertrophy"),
      equipmentAccess: "full_gym" as const,
      conservativeStart: false,
      catalog: CATALOG,
    };
    const plain = buildStarterRoutine({ ...input, reps: repRanges("hypertrophy") });
    const routine = buildStarterRoutine({ ...input, reps: repRanges("hypertrophy", ["strength"]) });
    for (const [d, day] of routine.days.entries()) {
      expect(day.exercises[0]).toMatchObject({ repMin: 3, repMax: 6 });
      // Only the first lift changes: same exercises, the second compound keeps 6–12.
      expect(day.exercises.map((e) => e.exerciseId)).toEqual(plain.days[d]!.exercises.map((e) => e.exerciseId));
      expect(day.exercises[1]).toMatchObject({ repMin: 6, repMax: 12 });
      expect(day.exercises.slice(1)).toEqual(plain.days[d]!.exercises.slice(1));
    }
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

describe("spreadTrainingDays", () => {
  it("spreads N days across the week", () => {
    expect(spreadTrainingDays(3)).toEqual([1, 3, 5]);
    expect(spreadTrainingDays(2)).toEqual([1, 4]);
    expect(spreadTrainingDays(0)).toEqual([1]);
    expect(spreadTrainingDays(9)).toHaveLength(7);
  });
});

describe("buildStarterRoutine with the equipment multi-select and focus areas", () => {
  const base = {
    trainingDays: [1, 3, 5],
    split: recommendSplit(3, 60, "intermediate"),
    reps: repRanges("hypertrophy"),
    cardio: cardioGuidance("active", "hypertrophy"),
    equipmentAccess: "bodyweight" as const,
    conservativeStart: true,
    catalog: CATALOG,
  };
  const names = (r: ReturnType<typeof buildStarterRoutine>) => r.days.flatMap((d) => d.exercises.map((e) => byId.get(e.exerciseId)!.name));

  it("the equipment list wins over the access level: kettlebells and machines count when chosen", () => {
    const routine = buildStarterRoutine({ ...base, equipment: ["kettlebells", "machines"], focusAreas: ["glutes", "legs"] });
    for (const e of routine.days.flatMap((d) => d.exercises)) {
      expect(isAvailableWithEquipment(byId.get(e.exerciseId)!.equipment, ["kettlebells", "machines"])).toBe(true);
    }
    expect(names(routine)).toEqual(expect.arrayContaining(["Swing con kettlebell", "Prensa"]));
    expect(names(routine)).not.toContain("Press de banca");
  });

  it("without focus areas the routine is unchanged; full body adds nothing", () => {
    const plain = buildStarterRoutine(base);
    expect(buildStarterRoutine({ ...base, focusAreas: [] })).toEqual(plain);
    expect(buildStarterRoutine({ ...base, focusAreas: ["full_body"] })).toEqual(plain);
  });

  it("focus areas add one exercise (within the session budget) or one set per prioritized muscle", () => {
    const plain = buildStarterRoutine({ ...base, equipmentAccess: "full_gym" });
    const focused = buildStarterRoutine({ ...base, equipmentAccess: "full_gym", focusAreas: ["chest", "arms"] });
    const max = base.split.exercisesPerSession.max;
    for (const [i, day] of focused.days.entries()) {
      const before = plain.days[i]!;
      const strength = (d: typeof day) => d.exercises.filter((e) => byId.get(e.exerciseId)?.type === "strength");
      expect(strength(day).length).toBeLessThanOrEqual(max);
      const volume = (d: typeof day, muscles: string[]) =>
        strength(d)
          .filter((e) => muscles.includes(byId.get(e.exerciseId)!.muscleGroup))
          .reduce((sum, e) => sum + e.sets, 0);
      expect(volume(day, ["chest"])).toBeGreaterThan(volume(before, ["chest"]));
      // Arms (not trained in a 5-exercise full-body day) take the free slot, biceps/triceps in turns.
      expect(volume(day, ["biceps", "triceps"])).toBeGreaterThan(volume(before, ["biceps", "triceps"]));
      // Untouched muscles keep their volume.
      expect(volume(day, ["legs"])).toBe(volume(before, ["legs"]));
      // Core stays at the end of the strength block.
      const muscles = strength(day).map((e) => byId.get(e.exerciseId)!.muscleGroup);
      const core = muscles.indexOf("core");
      if (core >= 0) expect(muscles.slice(core).every((m) => m === "core")).toBe(true);
    }
  });
});

describe("buildStarterRoutine: split balance and injuries", () => {
  const base = {
    reps: repRanges("hypertrophy"),
    cardio: cardioGuidance("moderate", "hypertrophy"),
    equipmentAccess: "full_gym" as const,
    conservativeStart: false,
    catalog: CATALOG,
  };
  const musclesOf = (exercises: { exerciseId: string }[]) => exercises.map((e) => byId.get(e.exerciseId)!.muscleGroup);

  it("pull days never include shoulder presses", () => {
    const routine = buildStarterRoutine({ ...base, trainingDays: [1, 2, 3, 4, 5, 6], split: recommendSplit(6, 75, "advanced") });
    const pullDays = routine.days.filter((d) => d.title === "Tirón");
    expect(pullDays).toHaveLength(2);
    for (const day of pullDays) {
      expect(musclesOf(day.exercises)).not.toContain("shoulders");
      expect(musclesOf(day.exercises)).toContain("back");
    }
  });

  it("5 days train legs twice a week (upper/lower + push/pull/legs)", () => {
    const split = recommendSplit(5, 60, "intermediate");
    const routine = buildStarterRoutine({ ...base, trainingDays: [1, 2, 3, 4, 5], split });
    expect(routine.days.map((d) => d.title)).toEqual(["Torso", "Pierna", "Empuje", "Tirón", "Pierna"]);
    const legDays = routine.days.filter((d) => musclesOf(d.exercises).includes("legs"));
    expect(legDays).toHaveLength(2);
  });

  it("injuries leave out the exercises that load the area; the next one for the muscle takes the slot", () => {
    const split = recommendSplit(3, 60, "intermediate");
    const plain = buildStarterRoutine({ ...base, trainingDays: [1, 3, 5], split });
    const knee = buildStarterRoutine({ ...base, trainingDays: [1, 3, 5], split, injuryAreas: ["knee"] });
    const names = (r: typeof plain) => r.days.flatMap((d) => d.exercises.map((e) => byId.get(e.exerciseId)!.name));
    expect(names(plain).some((n) => /Sentadilla|Prensa/.test(n))).toBe(true);
    expect(names(knee).some((n) => /Sentadilla|Prensa/.test(n))).toBe(false);
    // Legs are still trained, with a knee-friendly exercise.
    for (const day of knee.days) expect(musclesOf(day.exercises)).toContain("legs");
    expect(names(knee)).toContain("Curl femoral");

    const shoulder = buildStarterRoutine({ ...base, trainingDays: [1, 3, 5], split, injuryAreas: ["shoulder"] });
    expect(names(shoulder).some((n) => /Press militar|Press de hombros/.test(n))).toBe(false);
  });
});
