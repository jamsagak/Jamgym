import { describe, expect, it } from "vitest";
import {
  countsAsCardioSession,
  dailyStrengthError,
  earliestLogDate,
  isRealDate,
  logDateError,
  MAX_SETS_PER_EXERCISE_PER_DAY,
  MAX_STRENGTH_XP_PER_DAY,
  roundToIncrement,
  strengthSetError,
  strengthSetsError,
} from "./logRules";

const NO_BESTS = { maxWeightKg: null, maxE1rm: null };
const bench = { exerciseName: "Press de banca" };

describe("log dates (GAM-11)", () => {
  it("accepts today and the previous 7 days", () => {
    expect(logDateError("2026-12-13", "2026-12-13")).toBeNull();
    expect(logDateError("2026-12-06", "2026-12-13")).toBeNull();
    expect(earliestLogDate("2026-12-13")).toBe("2026-12-06");
  });

  it("rejects older, future and impossible dates with a clear message", () => {
    expect(logDateError("2026-12-05", "2026-12-13")).toBe("Solo puedes registrar entrenamientos de los últimos 7 días.");
    expect(logDateError("2026-12-14", "2026-12-13")).toBe("No puedes registrar entrenamientos en el futuro.");
    expect(logDateError("2026-02-31", "2026-12-13")).toMatch(/no existe/);
    expect(logDateError("2026-13-01", "2026-12-13")).toMatch(/no existe/);
  });

  it("isRealDate checks the calendar, leap years included", () => {
    expect(isRealDate("2028-02-29")).toBe(true);
    expect(isRealDate("2026-02-29")).toBe(false);
    expect(isRealDate("2026-4-01")).toBe(false);
  });
});

describe("roundToIncrement", () => {
  it("floors a load to the exercise step (0.5 kg without one)", () => {
    expect(roundToIncrement(100.01, 2.5)).toBe(100);
    expect(roundToIncrement(102.4, 2.5)).toBe(100);
    expect(roundToIncrement(102.5, 2.5)).toBe(102.5);
    expect(roundToIncrement(22.5, 2)).toBe(22);
    expect(roundToIncrement(10.3, 0)).toBe(10);
    expect(roundToIncrement(0.3, 1.25)).toBe(0);
  });
});

describe("strengthSetError (GAM-1)", () => {
  it("accepts normal sets, bodyweight sets and holds", () => {
    expect(strengthSetError({ weightKg: 60, reps: 10 }, NO_BESTS, bench)).toBeNull();
    expect(strengthSetError({ weightKg: 0, reps: 40 }, NO_BESTS, bench)).toBeNull();
    expect(strengthSetError({ weightKg: 0, reps: 120 }, NO_BESTS, { exerciseName: "Plancha", timed: true })).toBeNull();
  });

  it("rejects more than 100 reps (600 s for a hold) and loads over 500 kg", () => {
    expect(strengthSetError({ weightKg: 0, reps: 101 }, NO_BESTS, bench)).toMatch(/máximo por serie es 100/);
    expect(strengthSetError({ weightKg: 0, reps: 601 }, NO_BESTS, { exerciseName: "Plancha", timed: true })).toMatch(/600/);
    expect(strengthSetError({ weightKg: 1000, reps: 300 }, NO_BESTS, bench)).not.toBeNull();
    expect(strengthSetError({ weightKg: 501, reps: 1 }, NO_BESTS, bench)).toMatch(/500 kg/);
  });

  it("rejects a jump of more than 2.5× the previous best, but not a small absolute one", () => {
    const bests = { maxWeightKg: 60, maxE1rm: 80 };
    expect(strengthSetError({ weightKg: 150, reps: 5 }, bests, bench)).toBeNull(); // exactly 2.5×
    expect(strengthSetError({ weightKg: 152.5, reps: 1 }, bests, bench)).toBe(
      "152,5 kg en Press de banca es más de 2,5 veces tu mejor marca (60 kg). Revisa el peso: si es correcto, súbelo por pasos.",
    );
    // Light dumbbells: 4 kg → 12 kg is 3× but only +8 kg.
    expect(strengthSetError({ weightKg: 12, reps: 10 }, { maxWeightKg: 4, maxE1rm: 5.3 }, bench)).toBeNull();
  });

  it("rejects absurd reps at a known weight through the estimated 1RM", () => {
    const bests = { maxWeightKg: 100, maxE1rm: 133 };
    expect(strengthSetError({ weightKg: 100, reps: 100 }, bests, bench)).toMatch(/supera por mucho tu mejor marca/);
    expect(strengthSetError({ weightKg: 60, reps: 30 }, bests, bench)).toBeNull();
  });

  it("caps the first weighted log of an exercise (no history) at an estimated 1RM of 500 kg", () => {
    expect(strengthSetError({ weightKg: 300, reps: 10 }, NO_BESTS, bench)).toBeNull(); // 400 kg e1RM
    expect(strengthSetError({ weightKg: 400, reps: 10 }, NO_BESTS, bench)).toMatch(/no parece real/);
  });

  it("strengthSetsError returns the first failing set", () => {
    const error = strengthSetsError(
      [
        { weightKg: 60, reps: 10 },
        { weightKg: 0, reps: 150 },
      ],
      NO_BESTS,
      bench,
    );
    expect(error).toMatch(/repeticiones/);
    expect(strengthSetsError([{ weightKg: 60, reps: 10 }], NO_BESTS, bench)).toBeNull();
  });
});

describe("dailyStrengthError (GAM-1: limits per log and day, not only per set)", () => {
  const empty = { setsByExercise: {}, xp: 0 };
  const squat = (sets: number) => ({ exerciseId: "squat", exerciseName: "Sentadilla", sets });

  it("accepts a real session", () => {
    expect(dailyStrengthError(empty, [squat(5), { exerciseId: "bench", exerciseName: "Press", sets: 4 }], 900)).toBeNull();
    expect(dailyStrengthError({ setsByExercise: { squat: 6 }, xp: 500 }, [squat(6)], 500)).toBeNull();
  });

  it("caps the sets of one exercise per day, counting earlier logs and repeated entries", () => {
    expect(MAX_SETS_PER_EXERCISE_PER_DAY).toBe(12);
    expect(dailyStrengthError(empty, [squat(13)], 100)).toMatch(/más de 12 series de Sentadilla/);
    expect(dailyStrengthError({ setsByExercise: { squat: 10 }, xp: 0 }, [squat(3)], 100)).not.toBeNull();
    expect(dailyStrengthError(empty, [squat(7), squat(6)], 100)).not.toBeNull();
  });

  it("caps strength XP per day: 30 exercises × 30 maxed sets can no longer farm 520,000 XP", () => {
    expect(dailyStrengthError(empty, [squat(12)], 12 * 580)).toMatch(/máximo de XP de fuerza por día/);
    expect(dailyStrengthError({ setsByExercise: {}, xp: MAX_STRENGTH_XP_PER_DAY - 100 }, [squat(1)], 101)).not.toBeNull();
    expect(dailyStrengthError({ setsByExercise: {}, xp: MAX_STRENGTH_XP_PER_DAY - 100 }, [squat(1)], 100)).toBeNull();
  });
});

describe("countsAsCardioSession", () => {
  it("needs at least 3 minutes", () => {
    expect(countsAsCardioSession(2.5)).toBe(false);
    expect(countsAsCardioSession(3)).toBe(true);
  });
});
