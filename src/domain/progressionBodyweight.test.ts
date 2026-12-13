import { describe, expect, it } from "vitest";
import { exerciseNoteForDisplay, isLoadlessExercise, isTimedExercise, loadLabel } from "./exerciseMetrics";
import { recommendStrength, type StrengthConfig, type StrengthSession } from "./progression";

const pushUps: StrengthConfig = { repMin: 8, repMax: 20, targetSets: 3, incrementKg: 0 };
const plank: StrengthConfig = { repMin: 30, repMax: 60, targetSets: 3, incrementKg: 0, timed: true };

function session(date: string, sets: [number, number, (number | null)?][]): StrengthSession {
  return { performedOn: date, sets: sets.map(([weightKg, reps, rpe]) => ({ weightKg, reps, rpe: rpe ?? null })) };
}

const noKg = (reason: string) => expect(reason).not.toMatch(/\b0 kg\b/);

describe("bodyweight progression (incrementKg 0)", () => {
  it("starts with the target sets at the bottom of the range and no weight to pick", () => {
    const rec = recommendStrength(pushUps, []);
    expect(rec).toMatchObject({ kind: "start", weightKg: 0, sets: 3, targetReps: 8 });
    noKg(rec.reason);
  });

  it("adds reps while below the top of the range", () => {
    const rec = recommendStrength(pushUps, [session("2026-12-10", [[0, 14], [0, 12], [0, 11]])]);
    expect(rec).toMatchObject({ kind: "add_reps", weightKg: 0, sets: 3, targetReps: 15 });
    noKg(rec.reason);
  });

  it("adds a set (keeping the volume) once every set reaches the top, never a weight", () => {
    const rec = recommendStrength(pushUps, [session("2026-12-10", [[0, 20], [0, 20], [0, 20]])]);
    expect(rec).toMatchObject({ kind: "add_set", weightKg: 0, sets: 4, targetReps: 15 });
    expect(rec.reason).toContain("suma una serie (4)");
    noKg(rec.reason);
  });

  it("keeps the extra sets the athlete earned and progresses reps within them", () => {
    const rec = recommendStrength(pushUps, [session("2026-12-12", [[0, 16], [0, 15], [0, 15], [0, 15]])]);
    expect(rec).toMatchObject({ kind: "add_reps", sets: 4, targetReps: 17 });
  });

  it("asks for a harder variant at the set cap (target + 2)", () => {
    const five = Array.from({ length: 5 }, () => [0, 20] as [number, number]);
    const rec = recommendStrength(pushUps, [session("2026-12-14", five)]);
    expect(rec).toMatchObject({ kind: "harder_variant", sets: 5, targetReps: 20, weightKg: 0 });
    expect(rec.reason).toContain("variante más difícil");
  });

  it("does not add a set when the effort was maximal", () => {
    const rec = recommendStrength(pushUps, [session("2026-12-10", [[0, 20, 10], [0, 20], [0, 20]])]);
    expect(rec.kind).toBe("add_reps");
    expect(rec.sets).toBe(3);
  });

  it("never deloads a weight: a stall keeps adding reps", () => {
    const stalled = [
      session("2026-12-14", [[0, 12], [0, 11], [0, 10]]),
      session("2026-12-12", [[0, 12], [0, 11], [0, 10]]),
      session("2026-12-10", [[0, 12], [0, 11], [0, 10]]),
    ];
    const rec = recommendStrength(pushUps, stalled);
    expect(rec.kind).toBe("add_reps");
    expect(rec.weightKg).toBe(0);
  });

  it("suggests an easier variant after two sessions below the range", () => {
    const rec = recommendStrength(pushUps, [session("2026-12-12", [[0, 6], [0, 5], [0, 5]]), session("2026-12-10", [[0, 7], [0, 6], [0, 5]])]);
    expect(rec).toMatchObject({ kind: "decrease", weightKg: 0, targetReps: 8 });
    expect(rec.reason).toContain("variante más fácil");
    noKg(rec.reason);
  });

  it("carries an added load (vest) over without changing it", () => {
    const rec = recommendStrength(pushUps, [session("2026-12-10", [[10, 20], [10, 20], [10, 20]])]);
    expect(rec).toMatchObject({ kind: "add_set", weightKg: 10 });
  });
});

describe("timed holds", () => {
  it("counts seconds, in 5 s steps", () => {
    const start = recommendStrength(plank, []);
    expect(start.reason).toContain("segundos");
    expect(start.reason).not.toContain("repeticiones");
    const rec = recommendStrength(plank, [session("2026-12-10", [[0, 40], [0, 35], [0, 30]])]);
    expect(rec).toMatchObject({ kind: "add_reps", targetReps: 45 });
    expect(rec.reason).toContain("45 segundos");
  });

  it("adds a set at the top of the range and says seconds", () => {
    const rec = recommendStrength(plank, [session("2026-12-10", [[0, 60], [0, 60], [0, 60]])]);
    expect(rec).toMatchObject({ kind: "add_set", sets: 4, targetReps: 45 });
    expect(rec.reason).toContain("3×60 s");
  });

  it("loaded holds say seconds too", () => {
    const rec = recommendStrength({ ...plank, incrementKg: 2.5 }, [session("2026-12-10", [[5, 40], [5, 40], [5, 40]])]);
    expect(rec.kind).toBe("add_reps");
    expect(rec.reason).toContain("segundos");
  });
});

describe("loaded exercises done at bodyweight (weighted pull-ups at 0 kg)", () => {
  const pullUps: StrengthConfig = { repMin: 8, repMax: 12, targetSets: 3, incrementKg: 2.5 };

  it("adds reps without printing 0 kg", () => {
    const rec = recommendStrength(pullUps, [session("2026-12-10", [[0, 9], [0, 8], [0, 8]])]);
    expect(rec.kind).toBe("add_reps");
    expect(rec.reason).toContain("peso corporal");
    noKg(rec.reason);
  });

  it("moves to the first load step once the range is complete", () => {
    const rec = recommendStrength(pullUps, [session("2026-12-10", [[0, 12], [0, 12], [0, 12]])]);
    expect(rec).toMatchObject({ kind: "increase", weightKg: 2.5 });
    noKg(rec.reason);
  });

  it("never deloads or decreases from 0 kg", () => {
    const low = [session("2026-12-14", [[0, 5], [0, 5], [0, 5]]), session("2026-12-12", [[0, 5], [0, 5], [0, 5]]), session("2026-12-10", [[0, 6], [0, 5], [0, 5]])];
    const rec = recommendStrength(pullUps, low);
    expect(rec.kind).toBe("add_reps");
    noKg(rec.reason);
  });
});

describe("exercise metrics", () => {
  it("detects timed holds by name or catalog note", () => {
    expect(isTimedExercise({ name: "Plancha" })).toBe(true);
    expect(isTimedExercise({ name: "Plancha lateral" })).toBe(true);
    // The stored hint stays for detection but is not shown as-is (UX-3).
    expect(exerciseNoteForDisplay("Las repeticiones representan segundos.")).toBeNull();
    expect(exerciseNoteForDisplay("Las repeticiones representan segundos por lado.")).toBe("Segundos por lado.");
    expect(exerciseNoteForDisplay("Agarre neutro.")).toBe("Agarre neutro.");
    expect(exerciseNoteForDisplay(null)).toBeNull();
    expect(isTimedExercise({ name: "Hold", notes: "Las repeticiones representan segundos." })).toBe(true);
    expect(isTimedExercise({ name: "Flexiones" })).toBe(false);
  });

  it("treats a zero step as bodyweight progression", () => {
    expect(isLoadlessExercise({ incrementKg: 0 })).toBe(true);
    expect(isLoadlessExercise({ incrementKg: 2.5 })).toBe(false);
  });

  it("never labels a load as 0 kg", () => {
    expect(loadLabel(0, true)).toEqual({ kind: "bodyweight" });
    expect(loadLabel(null, true)).toEqual({ kind: "bodyweight" });
    expect(loadLabel(null, false)).toEqual({ kind: "choose" });
    expect(loadLabel(0, false)).toEqual({ kind: "none" });
    expect(loadLabel(17.5, true)).toEqual({ kind: "kg", kg: 17.5 });
  });
});
