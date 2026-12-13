import { describe, expect, it } from "vitest";
import { buildTrainingGuidelines, cardioGuidance, recommendSplit, repRanges } from "./bodyMetrics";
import { isAvailableWithEquipment } from "./equipment";
import { isCompoundExercise } from "./training";
import {
  buildStarterRoutine,
  buildStarterRoutineFor,
  isEquipmentCompatible,
  routineVolume,
  spreadTrainingDays,
  type CatalogExercise,
} from "./routineBuilder";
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

describe("buildStarterRoutine: deconditioned starts, compounds and short sessions", () => {
  const GYM: CatalogExercise[] = [
    ...CATALOG,
    ex("Peso muerto", "back", "Barra", 3, 6),
    ex("Dominadas", "back", "Peso corporal", 4, 10),
    ex("Dominada asistida", "back", "Máquina"),
    ex("Remo sentado en máquina", "back", "Máquina"),
    ex("Press de pecho en máquina", "chest", "Máquina"),
    ex("Press de hombros en máquina", "shoulders", "Máquina"),
    ex("Sentadilla hack", "legs", "Máquina"),
    ex("Extensión de cuádriceps", "legs", "Máquina", 10, 15),
  ];
  const gymById = new Map(GYM.map((e) => [e.id, e]));
  const names = (r: ReturnType<typeof buildStarterRoutine>) => r.days.flatMap((d) => d.exercises.map((e) => gymById.get(e.exerciseId)!.name));
  const base = {
    trainingDays: [1, 3, 5],
    split: recommendSplit(3, 60, "beginner"),
    reps: repRanges("strength"),
    cardio: cardioGuidance("sedentary", "strength"),
    equipmentAccess: "full_gym" as const,
    conservativeStart: true,
    catalog: GYM,
  };

  it("the plain routine uses barbell squats, deadlifts and pull-ups", () => {
    const plain = names(buildStarterRoutine(base));
    expect(plain).toEqual(expect.arrayContaining(["Sentadilla", "Peso muerto"]));
  });

  it("deconditioned: machine or dumbbell variants instead of barbell squat, deadlift and pull-ups", () => {
    const routine = buildStarterRoutine({ ...base, reps: repRanges("strength", [], { deconditioned: true }), deconditioned: true });
    const list = names(routine);
    for (const risky of ["Sentadilla", "Peso muerto", "Dominadas", "Dominada asistida", "Sentadilla hack", "Remo con barra", "Press militar", "Swing con kettlebell"]) {
      expect(list).not.toContain(risky);
    }
    // Machines lead each muscle: leg press, machine chest press, a machine or cable row.
    const [a] = routine.days.map((d) => d.exercises.map((e) => gymById.get(e.exerciseId)!));
    expect(a!.slice(0, 2).map((e) => e.name)).toEqual(["Prensa", "Press de pecho en máquina"]);
    expect(["Máquina", "Polea"]).toContain(a![2]!.equipment);
    // Rotated days keep a compound, non-barbell main lift.
    for (const day of routine.days) {
      const main = gymById.get(day.exercises[0]!.exerciseId)!;
      expect(main.muscleGroup).toBe("legs");
      expect(main.equipment).not.toBe("Barra");
      expect(isCompoundExercise(main)).toBe(true);
    }
    // Moderate reps on the main lifts (8–12), never heavy.
    const strength = routine.days.flatMap((d) => d.exercises).filter((e) => gymById.get(e.exerciseId)!.type === "strength" && e.repMin < 20);
    for (const e of strength) expect(e.repMin).toBeGreaterThanOrEqual(8);
  });

  it("a compound lift gets the compound range wherever it lands; heavy lifts never go above 10 reps", () => {
    // Full body: the back slot is the third one; the deadlift used to get the 10–15 accessory range.
    const routine = buildStarterRoutine({ ...base, reps: repRanges("general"), conservativeStart: false });
    const deadlifts = routine.days.flatMap((d) => d.exercises).filter((e) => gymById.get(e.exerciseId)!.name === "Peso muerto");
    expect(deadlifts.length).toBeGreaterThan(0);
    for (const e of deadlifts) expect(e).toMatchObject({ repMin: 8, repMax: 10 });
    const squats = routine.days.flatMap((d) => d.exercises).filter((e) => gymById.get(e.exerciseId)!.name === "Sentadilla");
    for (const e of squats) expect(e.repMax).toBeLessThanOrEqual(10);
  });

  it("isolation machines (adductors, abductors, pec deck) never lead a day and keep the accessory range", () => {
    const MACHINES: CatalogExercise[] = [
      ...GYM,
      ex("Aductores en máquina", "legs", "Máquina", 12, 20),
      ex("Abductores en máquina", "glutes", "Máquina", 12, 20),
      ex("Contractora", "chest", "Máquina", 10, 15),
    ];
    const machineById = new Map(MACHINES.map((e) => [e.id, e]));
    const isolationMachine = /^(Aductores en máquina|Abductores en máquina|Contractora)$/;
    const strength = repRanges("strength");
    const cases = [
      { ...base, catalog: MACHINES, reps: strength, trainingDays: [1, 2, 3, 4, 5, 6], split: recommendSplit(6, 75, "advanced"), conservativeStart: false },
      { ...base, catalog: MACHINES, reps: strength, trainingDays: [1, 2, 3, 4, 5], split: recommendSplit(5, 60, "intermediate"), conservativeStart: false },
      { ...base, catalog: MACHINES, reps: repRanges("strength", [], { deconditioned: true }), deconditioned: true },
      { ...base, catalog: MACHINES, reps: repRanges("strength", [], { deconditioned: true }), deconditioned: true, trainingDays: [1, 2, 3, 4, 5], split: recommendSplit(5, 45, "beginner") },
    ];
    for (const input of cases) {
      const routine = buildStarterRoutine(input);
      for (const day of routine.days) {
        const list = day.exercises.map((e) => ({ ...e, exercise: machineById.get(e.exerciseId)! }));
        // The day's main lifts are real compounds.
        for (const main of list.slice(0, 2).filter((e) => e.exercise.type === "strength")) {
          expect(isolationMachine.test(main.exercise.name), `${day.title}: ${main.exercise.name}`).toBe(false);
        }
        for (const e of list.filter((x) => isolationMachine.test(x.exercise.name))) {
          expect({ repMin: e.repMin, repMax: e.repMax }).toEqual({ repMin: input.reps.accessory.min, repMax: input.reps.accessory.max });
        }
      }
    }
    // The 6-day strength split does program them, as accessories.
    const sixDay = buildStarterRoutine(cases[0]!).days.flatMap((d) => d.exercises.map((e) => machineById.get(e.exerciseId)!.name));
    expect(sixDay.some((name) => isolationMachine.test(name))).toBe(true);
  });

  it("30-minute sessions get no cardio block on strength days; longer ones keep it", () => {
    const cardioDays = (r: ReturnType<typeof buildStarterRoutine>) =>
      r.days.filter((d) => d.exercises.some((e) => gymById.get(e.exerciseId)!.type === "cardio")).length;
    expect(cardioDays(buildStarterRoutine({ ...base, sessionMinutes: 30 }))).toBe(0);
    expect(cardioDays(buildStarterRoutine({ ...base, sessionMinutes: 45 }))).toBe(2);
    // Cardio-and-core days are cardio days whatever the length.
    const five = buildStarterRoutine({
      ...base,
      trainingDays: [1, 2, 3, 4, 5],
      split: recommendSplit(5, 30, "beginner"),
      sessionMinutes: 30,
    });
    expect(cardioDays(five)).toBe(1);
  });
});

describe("buildStarterRoutineFor and routineVolume", () => {
  const guidelines = buildTrainingGuidelines(
    {
      birthYear: 1996,
      sex: "male",
      heightCm: 180,
      weightKg: 80,
      bodyFatPct: null,
      activityLevel: "moderate",
      goal: "hypertrophy",
      experience: "intermediate",
      daysPerWeek: 3,
      sessionMinutes: 60,
      injuries: "me molesta la rodilla",
    },
    2026,
  );
  const profile = {
    trainingDays: [1, 3, 5],
    daysPerWeek: 3,
    equipmentAccess: "full_gym" as const,
    equipment: null,
    focusAreas: null,
    injuries: "me molesta la rodilla",
    sessionMinutes: 60,
  };

  it("builds the same routine as buildStarterRoutine with the guidelines (injuries included)", () => {
    const built = buildStarterRoutineFor(profile, guidelines, CATALOG);
    expect(built).toEqual(
      buildStarterRoutine({
        trainingDays: [1, 3, 5],
        split: guidelines.split,
        reps: guidelines.reps,
        cardio: guidelines.cardio,
        equipmentAccess: "full_gym",
        equipment: null,
        focusAreas: null,
        conservativeStart: guidelines.safety.conservativeStart,
        deconditioned: false,
        sessionMinutes: 60,
        catalog: CATALOG,
        injuryAreas: ["knee"],
      }),
    );
    expect(built.days.flatMap((d) => d.exercises.map((e) => byId.get(e.exerciseId)!.name))).not.toContain("Sentadilla");
  });

  it("counts the weekly sets per muscle the routine actually has", () => {
    const built = buildStarterRoutineFor(profile, guidelines, CATALOG);
    const volume = routineVolume(built, CATALOG);
    const expected: Record<string, number> = {};
    for (const e of built.days.flatMap((d) => d.exercises)) {
      const ex = byId.get(e.exerciseId)!;
      if (ex.type === "strength") expected[ex.muscleGroup] = (expected[ex.muscleGroup] ?? 0) + e.sets;
    }
    expect(volume.setsByMuscle).toEqual(expected);
    expect(volume.exercisesPerDay).toEqual({ min: 5, max: 5 });
    expect(volume.setsPerExercise).toEqual({ min: 3, max: 3 });
    expect(volume.cardioDays).toBe(2);
    expect(routineVolume({ name: "x", days: [] }, CATALOG)).toEqual({ setsByMuscle: {}, exercisesPerDay: null, setsPerExercise: null, cardioDays: 0 });
  });
});
