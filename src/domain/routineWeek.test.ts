import { describe, expect, it } from "vitest";
import { addDays } from "./dates";
import { nextScheduledDate, planStartDate, startDayPhrase, weekDayStatus } from "./routineWeek";

const today = "2026-12-09";

describe("weekDayStatus", () => {
  it("marks days without planned exercises as rest", () => {
    expect(weekDayStatus({ date: today, today, plannedExercises: 0, loggedExercises: 0 })).toBe("rest");
  });

  it("is done when every planned exercise was logged, even in the past", () => {
    expect(weekDayStatus({ date: "2026-12-07", today, plannedExercises: 5, loggedExercises: 5 })).toBe("done");
  });

  it("is partial when only some exercises were logged", () => {
    expect(weekDayStatus({ date: today, today, plannedExercises: 5, loggedExercises: 2 })).toBe("partial");
  });

  it("distinguishes today, missed and upcoming days with nothing logged", () => {
    expect(weekDayStatus({ date: today, today, plannedExercises: 5, loggedExercises: 0 })).toBe("today");
    expect(weekDayStatus({ date: "2026-12-07", today, plannedExercises: 5, loggedExercises: 0 })).toBe("missed");
    expect(weekDayStatus({ date: "2026-12-11", today, plannedExercises: 5, loggedExercises: 0 })).toBe("upcoming");
  });

  it("never marks days before the routine existed as missed", () => {
    const base = { today, plannedExercises: 5, routineStartedOn: "2026-12-08" };
    expect(weekDayStatus({ ...base, date: "2026-12-07", loggedExercises: 0 })).toBe("inactive");
    expect(weekDayStatus({ ...base, date: "2026-12-07", loggedExercises: 5 })).toBe("done");
    expect(weekDayStatus({ ...base, date: "2026-12-08", loggedExercises: 0 })).toBe("missed");
  });
});

describe("addDays", () => {
  it("crosses month and year boundaries", () => {
    expect(addDays("2026-12-28", 6)).toBe("2027-01-03");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("plan start", () => {
  // 2026-12-12 is a Saturday; 2026-12-14 the next Monday.
  it("finds the first scheduled day on or after a date", () => {
    expect(nextScheduledDate([1, 3, 5], "2026-12-12")).toBe("2026-12-14");
    expect(nextScheduledDate([6], "2026-12-12")).toBe("2026-12-12");
    expect(nextScheduledDate([], "2026-12-12")).toBeNull();
  });

  it("a routine created after the week's training days starts on its next training day", () => {
    expect(planStartDate({ scheduledDays: [1, 3, 5], routineStartedOn: "2026-12-12", today: "2026-12-12" })).toBe("2026-12-14");
    expect(planStartDate({ scheduledDays: [1, 3, 5], routineStartedOn: "2026-12-12", today: "2026-12-13" })).toBe("2026-12-14");
  });

  it("is null once the first training day arrived, or without training days", () => {
    expect(planStartDate({ scheduledDays: [1, 3, 5], routineStartedOn: "2026-12-12", today: "2026-12-14" })).toBeNull();
    expect(planStartDate({ scheduledDays: [1, 3, 5], routineStartedOn: "2026-11-02", today: "2026-12-12" })).toBeNull();
    expect(planStartDate({ scheduledDays: [], routineStartedOn: "2026-12-12", today: "2026-12-12" })).toBeNull();
  });

  it("words the start day", () => {
    expect(startDayPhrase("2026-12-14", "2026-12-12")).toBe("el lunes");
    expect(startDayPhrase("2026-12-13", "2026-12-12")).toBe("mañana");
    expect(startDayPhrase("2026-12-12", "2026-12-12")).toBe("hoy");
    expect(startDayPhrase("2026-12-16", "2026-12-12")).toBe("el miércoles");
  });
});
