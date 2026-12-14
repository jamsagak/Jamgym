import { describe, expect, it } from "vitest";
import { exerciseNamesOf, routineEditTarget, routineToDraftDays, type RoutineDaySource } from "./trainerRoutineDraft";

const view: RoutineDaySource[] = [
  {
    dayOfWeek: 4,
    title: "Pierna",
    exercises: [
      { exerciseId: "squat", sets: 4, repMin: 6, repMax: 8, exerciseName: "Sentadilla" },
      { exerciseId: "curl", sets: 3, repMin: 10, repMax: 12, exerciseName: "Curl femoral" },
    ],
  },
  {
    dayOfWeek: 1,
    title: "Empuje",
    exercises: [
      { exerciseId: "bench", sets: 5, repMin: 3, repMax: 5, exerciseName: "Press de banca" },
      { exerciseId: "dips", sets: 3, repMin: 8, repMax: 12, exerciseName: "Fondos" },
    ],
  },
];

describe("routineToDraftDays", () => {
  it("keeps days, exercises, sets, rep ranges and exercise order, sorted by weekday", () => {
    expect(routineToDraftDays(view)).toEqual([
      {
        dayOfWeek: 1,
        title: "Empuje",
        exercises: [
          { exerciseId: "bench", sets: 5, repMin: 3, repMax: 5 },
          { exerciseId: "dips", sets: 3, repMin: 8, repMax: 12 },
        ],
      },
      {
        dayOfWeek: 4,
        title: "Pierna",
        exercises: [
          { exerciseId: "squat", sets: 4, repMin: 6, repMax: 8 },
          { exerciseId: "curl", sets: 3, repMin: 10, repMax: 12 },
        ],
      },
    ]);
  });

  it("copies only the editable fields (no names or view extras) and never mutates the source", () => {
    const source = [{ ...view[0]!, dayName: "Jueves" }];
    const before = JSON.stringify(source);
    const [day] = routineToDraftDays(source);
    expect(Object.keys(day!).sort()).toEqual(["dayOfWeek", "exercises", "title"]);
    expect(Object.keys(day!.exercises[0]!).sort()).toEqual(["exerciseId", "repMax", "repMin", "sets"]);
    expect(JSON.stringify(source)).toBe(before);
    day!.exercises.push({ exerciseId: "extra", sets: 1, repMin: 1, repMax: 1 });
    expect(source[0]!.exercises).toHaveLength(2);
  });

  it("an empty routine gives no days", () => {
    expect(routineToDraftDays([])).toEqual([]);
  });
});

describe("exerciseNamesOf", () => {
  it("maps every named exercise id to its name", () => {
    expect(exerciseNamesOf(view)).toEqual({ squat: "Sentadilla", curl: "Curl femoral", bench: "Press de banca", dips: "Fondos" });
    expect(exerciseNamesOf([{ dayOfWeek: 1, title: "x", exercises: [{ exerciseId: "a", sets: 1, repMin: 1, repMax: 2 }] }])).toEqual({});
  });
});

describe("routineEditTarget", () => {
  const sent = [
    { id: "r3", name: "Rechazada", status: "rejected" },
    { id: "r2", name: "Pendiente nueva", status: "proposed" },
    { id: "r1", name: "Pendiente vieja", status: "proposed" },
  ];

  it("edits the newest unanswered proposal instead of creating another one", () => {
    expect(routineEditTarget(sent, true)).toEqual({ kind: "proposal", id: "r2", name: "Pendiente nueva" });
    expect(routineEditTarget(sent, false)).toEqual({ kind: "proposal", id: "r2", name: "Pendiente nueva" });
  });

  it("otherwise edits the active routine, or nothing without one", () => {
    const answered = [{ id: "r1", name: "Aceptada", status: "accepted" }, { id: "p1", name: "Por vincular", status: "pending_link" }];
    expect(routineEditTarget(answered, true)).toEqual({ kind: "active" });
    expect(routineEditTarget(answered, false)).toBeNull();
    expect(routineEditTarget([], false)).toBeNull();
  });
});
