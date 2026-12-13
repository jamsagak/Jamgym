import { describe, expect, it } from "vitest";
import {
  applyPhaseToCardio,
  applyPhaseToStrength,
  deloadSets,
  deloadWeight,
  effortText,
  isDeloadDate,
  mesocycleAnchor,
  mesocyclePhase,
  mesocyclePlan,
  phaseTarget,
  restartedCycleAnchor,
  starterWindow,
} from "./periodization";
import { recommendStrength, type CardioRecommendation, type StrengthRecommendation } from "./progression";

// 2026-11-30 is a Monday.
const ANCHOR = "2026-11-30";

describe("mesocycleAnchor", () => {
  it("routines started Monday–Thursday anchor to the Monday of that week", () => {
    expect(mesocycleAnchor({ routineStartedOn: "2026-11-30" })).toBe("2026-11-30");
    expect(mesocycleAnchor({ routineStartedOn: "2026-12-03" })).toBe("2026-11-30"); // Thursday
  });

  it("routines started Friday–Sunday anchor to the next Monday", () => {
    expect(mesocycleAnchor({ routineStartedOn: "2026-12-04" })).toBe("2026-12-07"); // Friday
    expect(mesocycleAnchor({ routineStartedOn: "2026-12-05" })).toBe("2026-12-07"); // Saturday
    expect(mesocycleAnchor({ routineStartedOn: "2026-12-06" })).toBe("2026-12-07"); // Sunday
  });

  it("an explicit cycle start wins (normalized to its Monday)", () => {
    expect(mesocycleAnchor({ cycleStartDate: "2026-12-14", routineStartedOn: "2026-11-01" })).toBe("2026-12-14");
    expect(mesocycleAnchor({ cycleStartDate: "2026-12-16", routineStartedOn: "2026-11-01" })).toBe("2026-12-14");
    expect(restartedCycleAnchor("2026-12-19")).toBe("2026-12-14");
  });
});

describe("mesocyclePhase", () => {
  const phase = (date: string, experience: "beginner" | "intermediate" | "advanced" = "intermediate") =>
    mesocyclePhase({ anchorDate: ANCHOR, date, experience });

  it("walks Inicio → Carga → Pico → Descarga and repeats", () => {
    expect(phase("2026-11-30")).toMatchObject({ cycle: 1, weekInCycle: 1, phase: "base", label: "Inicio", rpeRange: { min: 6, max: 7 } });
    expect(phase("2026-12-07")).toMatchObject({ cycle: 1, weekInCycle: 2, phase: "load", rpeRange: { min: 7, max: 8 } });
    expect(phase("2026-12-14")).toMatchObject({ cycle: 1, weekInCycle: 3, phase: "peak" });
    expect(phase("2026-12-21")).toMatchObject({ cycle: 1, weekInCycle: 4, phase: "deload", rpeRange: { min: 5, max: 6 } });
    expect(phase("2026-12-28")).toMatchObject({ cycle: 2, weekInCycle: 1, phase: "base" });
    expect(phase("2026-12-28").title).toBe("Ciclo 2 · Semana 1 — Inicio");
  });

  it("phase boundaries: Sunday is still the old week, Monday starts the next", () => {
    expect(phase("2026-12-20").phase).toBe("peak");
    expect(phase("2026-12-21").phase).toBe("deload");
    expect(phase("2026-12-27").phase).toBe("deload");
    expect(phase("2026-12-27")).toMatchObject({ weekStart: "2026-12-21", weekEnd: "2026-12-27", nextPhaseDate: "2026-12-28", nextPhaseLabel: "Inicio" });
    expect(phase("2026-12-28").phase).toBe("base");
  });

  it("days before the anchor are a 'Semana 0 · Adaptación' with Inicio rules", () => {
    const p = mesocyclePhase({ anchorDate: "2026-12-07", date: "2026-12-05", experience: "beginner" });
    expect(p).toMatchObject({ cycle: 0, weekInCycle: 0, phase: "adaptation", title: "Semana 0 · Adaptación", rpeRange: { min: 6, max: 7 } });
    expect(p).toMatchObject({ nextPhaseDate: "2026-12-07", nextPhaseLabel: "Inicio", setsFactor: 1, loadFactor: 1 });
  });

  it("peak effort depends on experience; beginners never reach failure", () => {
    expect(phase("2026-12-14", "beginner").rpeRange).toEqual({ min: 8, max: 8 });
    expect(phase("2026-12-14", "intermediate").rpeRange).toEqual({ min: 8, max: 9 });
    expect(phase("2026-12-14", "advanced").rpeRange).toEqual({ min: 9, max: 10 });
    for (const w of mesocyclePlan("beginner")) expect(w.rpeRange.max).toBeLessThan(10);
  });

  it("the deload week cuts sets, load and cardio", () => {
    expect(phase("2026-12-23")).toMatchObject({ setsFactor: 0.6, loadFactor: 0.9, cardioDurationFactor: 0.7 });
    expect(isDeloadDate(ANCHOR, "2026-12-23")).toBe(true);
    expect(isDeloadDate(ANCHOR, "2027-01-20")).toBe(true); // week 4 of cycle 2
    expect(isDeloadDate(ANCHOR, "2026-12-20")).toBe(false);
    expect(isDeloadDate(ANCHOR, "2026-11-29")).toBe(false); // before the anchor
  });
});

describe("mesocyclePlan and effort text", () => {
  it("lists the four weeks with reps in reserve", () => {
    const plan = mesocyclePlan("intermediate");
    expect(plan.map((w) => w.label)).toEqual(["Inicio", "Carga", "Pico", "Descarga"]);
    expect(plan[1]?.rirRange).toEqual({ min: 2, max: 3 });
    expect(effortText(plan[1]!)).toBe("esfuerzo 7–8 → te quedan 2–3 repeticiones");
    expect(effortText(mesocyclePlan("beginner")[2]!)).toBe("esfuerzo 8 → te quedan 2 repeticiones");
  });
});

describe("deload helpers", () => {
  it("about 40 % fewer sets, at least 2 (1 for single-set exercises)", () => {
    expect(deloadSets(1)).toBe(1);
    expect(deloadSets(2)).toBe(2);
    expect(deloadSets(3)).toBe(2);
    expect(deloadSets(4)).toBe(2);
    expect(deloadSets(5)).toBe(3);
  });

  it("about 10 % lighter, rounded to the increment", () => {
    expect(deloadWeight(52.5, 2.5)).toBe(47.5);
    expect(deloadWeight(100, 2.5)).toBe(90);
    expect(deloadWeight(12, 1)).toBe(11);
    expect(deloadWeight(0, 2.5)).toBe(0);
  });
});

describe("applying the phase to the engine", () => {
  const base: StrengthRecommendation = {
    kind: "increase",
    reasonCode: "increase",
    weightKg: 52.5,
    targetReps: 8,
    sets: 3,
    reason: "Sube.",
  };

  it("non-deload weeks keep the numbers and attach the effort target", () => {
    const out = applyPhaseToStrength(base, mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-08", experience: "intermediate" }), 2.5);
    expect(out.recommendation).toBe(base);
    expect(out.phase).toMatchObject({ phase: "load", deload: false, note: null });
    expect(out.phase.effort).toBe("Esta semana: esfuerzo 7–8 → te quedan 2–3 repeticiones");
  });

  it("deload week: fewer sets and ~10 % less load", () => {
    const out = applyPhaseToStrength(base, mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-22", experience: "intermediate" }), 2.5);
    expect(out.recommendation).toMatchObject({ kind: "increase", weightKg: 47.5, sets: 2, targetReps: 8 });
    expect(out.recommendation.reason).toMatch(/descarga/i);
    expect(out.phase).toMatchObject({ deload: true, rpeRange: { min: 5, max: 6 } });
    expect(out.phase.note).toMatch(/ligero/);
  });

  it("does not cut the load twice after a reactive deload, and keeps 'start' without a weight", () => {
    const deload = mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-22", experience: "beginner" });
    const reactive = applyPhaseToStrength({ ...base, kind: "deload", reasonCode: "deload", weightKg: 45 }, deload, 2.5);
    expect(reactive.recommendation).toMatchObject({ weightKg: 45, sets: 2 });
    const start = applyPhaseToStrength(recommendStrength({ repMin: 8, repMax: 12, targetSets: 4, incrementKg: 2.5 }, []), deload, 2.5);
    expect(start.recommendation).toMatchObject({ kind: "start", weightKg: null, sets: 2 });
  });

  it("cardio: deload week ~30 % shorter, other phases unchanged", () => {
    const rec: CardioRecommendation = { kind: "duration", reasonCode: "duration", durationMin: 30, speedKmh: 5, inclinePct: 3, reason: "x" };
    const deload = applyPhaseToCardio(rec, mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-22", experience: "beginner" }));
    expect(deload.recommendation).toMatchObject({ durationMin: 21, speedKmh: 5, inclinePct: 3 });
    const peak = applyPhaseToCardio(rec, mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-15", experience: "beginner" }));
    expect(peak.recommendation).toBe(rec);
  });
});

describe("conservative start (first 2 weeks of a routine)", () => {
  // Routine started Monday 2026-11-30 (= ANCHOR): week 1 Inicio, week 2 Carga (RPE 7–8).
  const starter = starterWindow(ANCHOR);

  it("ends 14 days after the routine starts", () => {
    expect(starter).toEqual({ from: ANCHOR, until: "2026-12-14" });
  });

  it("caps the effort at RPE 6–7 during the first 2 weeks, then the cycle takes over", () => {
    const week2 = mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-09", experience: "beginner", starter });
    expect(week2).toMatchObject({ phase: "load", starter: true, rpeRange: { min: 6, max: 7 }, rirRange: { min: 3, max: 4 } });
    expect(phaseTarget(week2).note).toMatch(/Primeras 2 semanas/);
    const week1 = mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-01", experience: "beginner", starter });
    expect(week1).toMatchObject({ starter: true, rpeRange: { min: 6, max: 7 } });

    const week3 = mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-14", experience: "beginner", starter });
    expect(week3).toMatchObject({ phase: "peak", starter: false, rpeRange: { min: 8, max: 8 } });
    expect(phaseTarget(week3).note).toBeNull();
  });

  it("dates before the routine started are not part of it", () => {
    expect(mesocyclePhase({ anchorDate: "2026-11-02", date: "2026-11-11", experience: "beginner", starter })).toMatchObject({
      phase: "load",
      starter: false,
      rpeRange: { min: 7, max: 8 },
    });
  });

  it("without a conservative start nothing changes", () => {
    const plain = mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-09", experience: "beginner" });
    expect(plain).toMatchObject({ phase: "load", starter: false, rpeRange: { min: 7, max: 8 } });
    expect(mesocyclePhase({ anchorDate: ANCHOR, date: "2026-12-09", experience: "beginner", starter: null })).toEqual(plain);
  });

  it("a routine started on a Friday: adaptation days and week 1 are inside, the deload keeps its own target", () => {
    const friday = "2026-12-04";
    const window = starterWindow(friday);
    const anchor = mesocycleAnchor({ routineStartedOn: friday });
    expect(mesocyclePhase({ anchorDate: anchor, date: "2026-12-05", experience: "intermediate", starter: window })).toMatchObject({
      phase: "adaptation",
      starter: true,
    });
    // Monday 2026-12-14 is week 2 (Carga) of the cycle but day 10 of the routine: still capped.
    expect(mesocyclePhase({ anchorDate: anchor, date: "2026-12-14", experience: "intermediate", starter: window })).toMatchObject({
      phase: "load",
      rpeRange: { min: 6, max: 7 },
    });
    expect(mesocyclePhase({ anchorDate: anchor, date: "2026-12-18", experience: "intermediate", starter: window })).toMatchObject({
      phase: "load",
      starter: false,
      rpeRange: { min: 7, max: 8 },
    });
    // A deload inside the window (a restarted cycle) keeps RPE 5–6.
    expect(
      mesocyclePhase({ anchorDate: "2026-11-16", date: "2026-12-07", experience: "intermediate", starter: { from: "2026-11-30", until: "2026-12-10" } }),
    ).toMatchObject({ phase: "deload", starter: false, rpeRange: { min: 5, max: 6 } });
  });
});
