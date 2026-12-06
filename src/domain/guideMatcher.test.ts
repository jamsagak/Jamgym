import { describe, expect, it } from "vitest";
import { SEED_EXERCISES } from "../db/seed";
import { SEED_GUIDES } from "../db/seedGuides";
import { guideCatalogSnapshot } from "../server/exercises/guideSnapshot";
import type { GuideCatalogEntry } from "./exerciseGuide";
import { GUIDE_MATCH_THRESHOLD, matchExerciseGuide, translateExerciseName, type GuideMatchInput } from "./guideMatcher";
import type { ExerciseType, MuscleGroup } from "./types";

// Real free-exercise-db catalog (bundled snapshot, 880 entries).
const catalog = guideCatalogSnapshot();

const match = (name: string, equipment: string, muscleGroup: MuscleGroup, type: ExerciseType = "strength") =>
  matchExerciseGuide({ name, equipment, muscleGroup, type }, catalog)?.entry.id ?? null;

describe("translateExerciseName", () => {
  it.each([
    ["Press de banca", "bench press"],
    ["Jalón al pecho", "lat pulldown"],
    ["Peso muerto rumano con mancuernas", "romanian deadlift @dumbbell"],
    ["Elevación de talones", "calf raise"],
    ["Pájaros", "reverse fly"],
    ["Curl de pierna acostado", "leg curl lying"],
    ["Sentadilla búlgara", "split squat"],
    ["Remo a una mano con mancuerna", "row one arm @dumbbell"],
    ["Face pull", "face pull"],
  ])("%s → %s", (spanish, english) => {
    expect(translateExerciseName(spanish)).toBe(english);
  });
});

describe("matchExerciseGuide", () => {
  it.each<[string, string, MuscleGroup, string]>([
    ["Press de pecho en máquina", "Máquina", "chest", "Leverage_Chest_Press"],
    ["Remo sentado en máquina", "Máquina", "back", "Seated_Cable_Rows"],
    ["Curl de pierna acostado", "Máquina", "legs", "Lying_Leg_Curls"],
    ["Curl femoral sentado", "Máquina", "legs", "Seated_Leg_Curl"],
    ["Extensión de tríceps con cuerda", "Polea", "triceps", "Triceps_Pushdown_-_Rope_Attachment"],
    ["Extensión de tríceps con barra", "Polea", "triceps", "Triceps_Pushdown"],
    ["Extensión de tríceps sobre la cabeza", "Mancuernas", "triceps", "Standing_Dumbbell_Triceps_Extension"],
    ["Dominada asistida", "Máquina", "back", "Band_Assisted_Pull-Up"],
    ["Jalón agarre cerrado", "Polea", "back", "Close-Grip_Front_Lat_Pulldown"],
    ["Press de hombros en máquina", "Máquina", "shoulders", "Leverage_Shoulder_Press"],
    ["Pájaros", "Mancuernas", "shoulders", "Reverse_Flyes"],
    ["Abductores en máquina", "Máquina", "glutes", "Thigh_Abductor"],
    ["Elevación de talones", "Máquina", "legs", "Standing_Calf_Raises"],
    ["Gemelos sentado", "Máquina", "legs", "Seated_Calf_Raise"],
    ["Curl predicador", "Barra Z", "biceps", "Preacher_Curl"],
    ["Curl en polea", "Polea", "biceps", "Standing_Biceps_Cable_Curl"],
    ["Sentadilla búlgara", "Mancuernas", "legs", "Split_Squat_with_Dumbbells"],
    ["Sentadilla en multipower", "Multipower", "legs", "Smith_Machine_Squat"],
    ["Peso muerto rumano con mancuernas", "Mancuernas", "legs", "Stiff-Legged_Dumbbell_Deadlift"],
    ["Remo con barra", "Barra", "back", "Bent_Over_Barbell_Row"],
    ["Remo en polea baja", "Polea", "back", "Seated_Cable_Rows"],
    ["Aperturas en polea", "Polea", "chest", "Cable_Crossover"],
    ["Puente de glúteo", "Peso corporal", "glutes", "Butt_Lift_Bridge"],
    ["Patada de glúteo en polea", "Polea", "glutes", "One-Legged_Cable_Kickback"],
    ["Abdominales en máquina", "Máquina", "core", "Ab_Crunch_Machine"],
    ["Elevación de piernas colgado", "Peso corporal", "core", "Hanging_Leg_Raise"],
    ["Kettlebell swing", "Kettlebell", "glutes", "One-Arm_Kettlebell_Swings"],
    ["Bench press", "Barra", "chest", "Barbell_Bench_Press_-_Medium_Grip"],
  ])("%s (%s) → %s", (name, equipment, muscleGroup, expected) => {
    expect(match(name, equipment, muscleGroup)).toBe(expected);
  });

  it("matches cardio only against cardio entries", () => {
    expect(match("Remo ergómetro", "Remo", "cardio", "cardio")).toBe("Rowing_Stationary");
    expect(match("Caminata al aire libre", "Ninguno", "cardio", "cardio")).toBe("Trail_Running_Walking");
    // A rowing machine is not a back row, and a back row is not cardio.
    expect(match("Remo", "Máquina", "cardio", "cardio")).toBeNull();
  });

  it.each<[string, string, MuscleGroup]>([
    ["Ejercicio raro inventado", "", "legs"],
    ["Remo Pendlay", "Barra", "back"],
    ["Remo con banda", "Banda", "back"],
    ["Hip thrust en máquina", "Máquina", "glutes"],
    ["Peso muerto con kettlebell", "Kettlebell", "legs"],
    ["Estiramiento de isquios", "", "legs"],
    // Right movement, wrong muscle group: no match rather than a doubtful one.
    ["Press de banca", "Barra", "legs"],
  ])("prefers no image over a doubtful one: %s", (name, equipment, muscleGroup) => {
    expect(match(name, equipment, muscleGroup)).toBeNull();
  });

  it("never returns a variant the name does not ask for", () => {
    // "Sentadilla" must not become a hack, split, jump or pistol squat; "Peso muerto" not a sumo one.
    expect(match("Sentadilla", "Barra", "legs")).toBe("Barbell_Squat");
    expect(match("Peso muerto", "Barra", "back")).toBe("Barbell_Deadlift");
    expect(match("Curl con barra", "Barra", "biceps")).toBe("Barbell_Curl");
  });

  it("skips entries without images and is deterministic", () => {
    const noImages: GuideCatalogEntry = { id: "Fake_Squat", name: "Squat", primaryMuscles: ["quadriceps"], equipment: "barbell", images: [] };
    const input: GuideMatchInput = { name: "Sentadilla", equipment: "Barra", muscleGroup: "legs", type: "strength" };
    expect(matchExerciseGuide(input, [noImages])).toBeNull();
    const first = matchExerciseGuide(input, catalog);
    expect(first?.score).toBeGreaterThanOrEqual(GUIDE_MATCH_THRESHOLD);
    expect(matchExerciseGuide(input, [...catalog].reverse())?.entry.id).toBe(first?.entry.id);
  });

  it("finds the seeded illustration for every seeded exercise (accuracy check)", () => {
    // Known, acceptable disagreement: a seated cable row illustrates a seated row machine well enough.
    const acceptable: Record<string, string> = { "Remo sentado en máquina": "Seated_Cable_Rows" };
    const misses = SEED_EXERCISES.filter((e) => {
      const id = match(e.name, e.equipment, e.muscleGroup, e.type);
      return id !== SEED_GUIDES[e.name]?.guideRef && id !== acceptable[e.name];
    }).map((e) => `${e.name} → ${match(e.name, e.equipment, e.muscleGroup, e.type)}`);
    expect(misses).toEqual([]);
  });
});
