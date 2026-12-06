import { describe, expect, it } from "vitest";
import {
  addExercise,
  applySessionChanges,
  dayProblem,
  defaultPrescription,
  indexOfExercise,
  moveExercise,
  removeExercise,
  renameDay,
  replaceExercise,
  RoutineEditError,
  sameDay,
  updatePrescription,
  withReplacement,
  type EditableDay,
  type ExerciseDefaults,
} from "./routineEdit";

const day: EditableDay = {
  dayOfWeek: 1,
  title: "Empuje",
  exercises: [
    { exerciseId: "bench", sets: 4, repMin: 6, repMax: 10 },
    { exerciseId: "ohp", sets: 3, repMin: 8, repMax: 12 },
    { exerciseId: "dips", sets: 3, repMin: 6, repMax: 12 },
  ],
};
const ids = (d: EditableDay) => d.exercises.map((e) => e.exerciseId);
const strength = (id: string, extra: Partial<ExerciseDefaults> = {}): ExerciseDefaults => ({
  id,
  type: "strength",
  repMin: 10,
  repMax: 15,
  targetSets: 3,
  ...extra,
});

describe("replaceExercise", () => {
  it("keeps sets and rep range when a strength exercise replaces another", () => {
    const next = replaceExercise(day, 0, strength("db-bench"), "strength");
    expect(next.exercises[0]).toEqual({ exerciseId: "db-bench", sets: 4, repMin: 6, repMax: 10 });
    expect(day.exercises[0]!.exerciseId).toBe("bench"); // immutable
  });

  it("uses the new exercise's defaults when the type changes", () => {
    const next = replaceExercise(day, 2, { id: "walk", type: "cardio", repMin: 1, repMax: 1, targetSets: 1 }, "strength");
    expect(next.exercises[2]).toEqual({ exerciseId: "walk", sets: 1, repMin: 1, repMax: 1 });
    const back = replaceExercise(next, 2, strength("curl"), "cardio");
    expect(back.exercises[2]).toEqual({ exerciseId: "curl", sets: 3, repMin: 10, repMax: 15 });
  });

  it("rejects an exercise already in the day", () => {
    expect(() => replaceExercise(day, 0, strength("ohp"), "strength")).toThrow(RoutineEditError);
    // Replacing an exercise with itself is a no-op, not a duplicate.
    expect(replaceExercise(day, 0, strength("bench"), "strength").exercises[0]).toEqual(day.exercises[0]);
  });
});

describe("removeExercise", () => {
  it("removes by index", () => {
    expect(ids(removeExercise(day, 1))).toEqual(["bench", "dips"]);
  });

  it("keeps at least one exercise", () => {
    const one = removeExercise(removeExercise(day, 0), 0);
    expect(() => removeExercise(one, 0)).toThrow(/al menos un ejercicio/);
  });

  it("rejects an index outside the day", () => {
    expect(() => removeExercise(day, 7)).toThrow(RoutineEditError);
  });
});

describe("moveExercise", () => {
  it("moves down, up and clamps the target", () => {
    expect(ids(moveExercise(day, 0, 2))).toEqual(["ohp", "dips", "bench"]);
    expect(ids(moveExercise(day, 2, 0))).toEqual(["dips", "bench", "ohp"]);
    expect(ids(moveExercise(day, 1, 99))).toEqual(["bench", "dips", "ohp"]);
    expect(ids(moveExercise(day, 1, -5))).toEqual(["ohp", "bench", "dips"]);
    expect(moveExercise(day, 1, 1)).toBe(day);
  });
});

describe("addExercise", () => {
  it("adds at the end with the exercise's own defaults", () => {
    const next = addExercise(day, strength("flies", { repMin: 12, repMax: 20, targetSets: 2 }));
    expect(next.exercises.at(-1)).toEqual({ exerciseId: "flies", sets: 2, repMin: 12, repMax: 20 });
  });

  it("adds at a position and rejects duplicates and full days", () => {
    expect(ids(addExercise(day, strength("x"), 1))).toEqual(["bench", "x", "ohp", "dips"]);
    expect(() => addExercise(day, strength("bench"))).toThrow(/ya está/);
    let full = day;
    for (let i = 0; full.exercises.length < 15; i++) full = addExercise(full, strength(`e${i}`));
    expect(() => addExercise(full, strength("one-more"))).toThrow(/como máximo 15/);
  });

  it("clamps catalog defaults into the routine limits", () => {
    expect(defaultPrescription(strength("x", { targetSets: 0, repMin: 12, repMax: 8 }))).toEqual({ sets: 1, repMin: 12, repMax: 12 });
    expect(defaultPrescription({ id: "c", type: "cardio", repMin: 30, repMax: 60, targetSets: 4 })).toEqual({ sets: 1, repMin: 1, repMax: 1 });
  });
});

describe("updatePrescription", () => {
  it("changes sets and rep range within limits", () => {
    const next = updatePrescription(day, 0, { sets: 5, repMax: 8 });
    expect(next.exercises[0]).toEqual({ exerciseId: "bench", sets: 5, repMin: 6, repMax: 8 });
    expect(updatePrescription(day, 0, { sets: 0 }).exercises[0]!.sets).toBe(1);
    expect(updatePrescription(day, 0, { sets: 42 }).exercises[0]!.sets).toBe(10);
  });

  it("keeps the range valid by moving the other bound", () => {
    expect(updatePrescription(day, 0, { repMin: 12 }).exercises[0]).toMatchObject({ repMin: 12, repMax: 12 });
    expect(updatePrescription(day, 0, { repMax: 4 }).exercises[0]).toMatchObject({ repMin: 4, repMax: 4 });
  });
});

describe("day helpers", () => {
  it("renames, finds and validates", () => {
    expect(renameDay(day, "Pecho y hombro").title).toBe("Pecho y hombro");
    expect(renameDay(day, "x".repeat(80)).title).toHaveLength(60);
    expect(indexOfExercise(day, "dips")).toBe(2);
    expect(() => indexOfExercise(day, "nope")).toThrow(RoutineEditError);
    expect(dayProblem(day)).toBeNull();
    expect(dayProblem(renameDay(day, "  "))).toMatch(/nombre/);
    expect(dayProblem({ ...day, exercises: [day.exercises[0]!, day.exercises[0]!] })).toMatch(/repetido/);
  });

  it("detects changes", () => {
    expect(sameDay(day, { ...day, exercises: [...day.exercises] })).toBe(true);
    expect(sameDay(day, moveExercise(day, 0, 1))).toBe(false);
    expect(sameDay(day, updatePrescription(day, 1, { sets: 4 }))).toBe(false);
    expect(sameDay(day, renameDay(day, "Otro"))).toBe(false);
  });
});

describe("today-only changes", () => {
  const base = day.exercises;

  it("applies replacements (keeping the prescription) and skips in order", () => {
    const changes = withReplacement([], "bench", "strength", strength("db-bench"));
    expect(applySessionChanges(base, changes).map((e) => e.exerciseId)).toEqual(["db-bench", "ohp", "dips"]);
    expect(applySessionChanges(base, changes)[0]).toMatchObject({ sets: 4, repMin: 6, repMax: 10 });
    const skipped = [...changes, { kind: "skip" as const, exerciseId: "ohp" }];
    expect(applySessionChanges(base, skipped).map((e) => e.exerciseId)).toEqual(["db-bench", "dips"]);
    expect(base.map((e) => e.exerciseId)).toEqual(["bench", "ohp", "dips"]);
  });

  it("replacing a replacement updates the original change; going back drops it", () => {
    const first = withReplacement([], "bench", "strength", strength("db-bench"));
    const second = withReplacement(first, "db-bench", "strength", strength("pushup"));
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({ kind: "replace", fromId: "bench", to: { id: "pushup" } });
    expect(withReplacement(second, "pushup", "strength", strength("bench"))).toEqual([]);
  });

  it("ignores changes whose exercise is no longer in the day", () => {
    expect(applySessionChanges(base, [{ kind: "skip", exerciseId: "gone" }])).toEqual(base);
  });
});
