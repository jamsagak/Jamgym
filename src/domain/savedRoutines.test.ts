import { describe, expect, it } from "vitest";
import {
  ACTIVE_ROUTINE_NOT_DELETABLE,
  deleteRefusal,
  isManageable,
  isSavedRoutine,
  ROUTINE_ID_RE,
  ROUTINE_NOT_FOUND,
  withEditedDay,
  type ManagedRoutineState,
} from "./savedRoutines";

const saved: ManagedRoutineState = { active: false, status: "accepted", archivedAt: null };
const active: ManagedRoutineState = { ...saved, active: true };
const archived: ManagedRoutineState = { ...saved, archivedAt: new Date("2026-12-01T12:00:00Z") };
const proposed: ManagedRoutineState = { ...saved, status: "proposed" };
const rejected: ManagedRoutineState = { ...saved, status: "rejected" };

describe("isManageable", () => {
  it("accepts the person's own routines, saved or active", () => {
    expect(isManageable(saved)).toBe(true);
    expect(isManageable(active)).toBe(true);
  });

  it("leaves out deleted routines, trainer proposals and missing rows", () => {
    expect(isManageable(archived)).toBe(false);
    expect(isManageable(proposed)).toBe(false);
    expect(isManageable(rejected)).toBe(false);
    expect(isManageable(null)).toBe(false);
    expect(isManageable(undefined)).toBe(false);
  });
});

describe("isSavedRoutine", () => {
  it("is only an inactive, accepted routine that was not deleted", () => {
    expect(isSavedRoutine(saved)).toBe(true);
    expect(isSavedRoutine(active)).toBe(false);
    expect(isSavedRoutine(archived)).toBe(false);
    expect(isSavedRoutine(proposed)).toBe(false);
  });
});

describe("deleteRefusal", () => {
  it("lets a saved routine be deleted", () => {
    expect(deleteRefusal(saved)).toBeNull();
  });

  it("never deletes the active routine", () => {
    expect(deleteRefusal(active)).toBe(ACTIVE_ROUTINE_NOT_DELETABLE);
  });

  it("treats a missing, already deleted or proposed routine as not found", () => {
    expect(deleteRefusal(null)).toBe(ROUTINE_NOT_FOUND);
    expect(deleteRefusal(archived)).toBe(ROUTINE_NOT_FOUND);
    expect(deleteRefusal(proposed)).toBe(ROUTINE_NOT_FOUND);
    expect(deleteRefusal(rejected)).toBe(ROUTINE_NOT_FOUND);
  });
});

describe("ROUTINE_ID_RE", () => {
  it("matches uuids only", () => {
    expect(ROUTINE_ID_RE.test("0b6d1d0e-4c1a-4f6e-9a39-2a3c3f1e8b7d")).toBe(true);
    expect(ROUTINE_ID_RE.test("0B6D1D0E-4C1A-4F6E-9A39-2A3C3F1E8B7D")).toBe(true);
    expect(ROUTINE_ID_RE.test("------------------------------------")).toBe(false);
    expect(ROUTINE_ID_RE.test("not-a-uuid")).toBe(false);
    expect(ROUTINE_ID_RE.test("")).toBe(false);
  });
});

describe("withEditedDay", () => {
  const ex = (exerciseId: string) => ({ exerciseId, sets: 3, repMin: 8, repMax: 12 });
  const days = [
    { dayOfWeek: 1, title: "Pecho", exercises: [ex("a")] },
    { dayOfWeek: 3, title: "Pierna", exercises: [ex("b")] },
  ];

  it("replaces only the edited weekday, keeping order and the other days", () => {
    const result = withEditedDay(days, { dayOfWeek: 3, title: "Pierna pesada", exercises: [ex("c"), ex("b")] });
    expect(result).toEqual([days[0], { dayOfWeek: 3, title: "Pierna pesada", exercises: [ex("c"), ex("b")] }]);
    expect(result?.[0]).toBe(days[0]);
  });

  it("does not change the input", () => {
    withEditedDay(days, { dayOfWeek: 1, title: "Otro", exercises: [] });
    expect(days[0]?.title).toBe("Pecho");
  });

  it("is null when the routine does not train that day", () => {
    expect(withEditedDay(days, { dayOfWeek: 2, title: "Nuevo", exercises: [ex("a")] })).toBeNull();
  });
});
