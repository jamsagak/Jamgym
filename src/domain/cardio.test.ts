import { describe, expect, it } from "vitest";
import { cardioTypeOf, formatCardioSession, inferCardioType, tracksSpeedAndIncline } from "./cardio";
import { recommendCardio, TIMED_CARDIO_MINUTES } from "./progression";

describe("inferCardioType", () => {
  it("maps the catalog's cardio exercises", () => {
    expect(inferCardioType("Caminata en cinta", "Cinta")).toBe("treadmill");
    expect(inferCardioType("Correr en cinta", "Cinta")).toBe("treadmill");
    expect(inferCardioType("Bicicleta estática", "Bicicleta")).toBe("bike");
    expect(inferCardioType("Elíptica", "Elíptica")).toBe("elliptical");
    expect(inferCardioType("Remo ergómetro", "Remo")).toBe("rower");
    expect(inferCardioType("Saltar la cuerda", "Cuerda")).toBe("rope");
    expect(inferCardioType("Escaladora", "Máquina")).toBe("stairs");
    expect(inferCardioType("Caminata al aire libre", "Ninguno")).toBe("other");
  });

  it("falls back to the equipment, then to other", () => {
    expect(inferCardioType("Spinning", "")).toBe("bike");
    expect(inferCardioType("Intervalos", "Bicicleta")).toBe("bike");
    expect(inferCardioType("Natación", "")).toBe("other");
  });

  it("a stored type wins over the name", () => {
    expect(cardioTypeOf({ name: "Cardio del lunes", equipment: "", cardioType: "rower" })).toBe("rower");
    expect(cardioTypeOf({ name: "Bicicleta estática", cardioType: null })).toBe("bike");
  });

  it("only the treadmill tracks speed and incline", () => {
    expect(tracksSpeedAndIncline("treadmill")).toBe(true);
    for (const type of ["bike", "elliptical", "rower", "rope", "stairs", "other"] as const) expect(tracksSpeedAndIncline(type)).toBe(false);
  });

  it("formats a session without inventing speed or incline", () => {
    expect(formatCardioSession({ durationMin: 20, speedKmh: 6, inclinePct: 2 }, true)).toBe("20 min · 6 km/h · 2 %");
    expect(formatCardioSession({ durationMin: 20, speedKmh: 0, inclinePct: 0 }, false)).toBe("20 min");
    expect(formatCardioSession({ durationMin: 20, speedKmh: 18, inclinePct: 0 }, false)).toBe("20 min · 18 km/h");
  });
});

describe("recommendCardio by cardio type", () => {
  const session = (durationMin: number, rpe: number | null = null, speedKmh = 0, inclinePct = 0) => ({ durationMin, speedKmh, inclinePct, rpe });

  it("the treadmill keeps the duration → speed → incline progression (default type)", () => {
    expect(recommendCardio(null, "beginner")).toMatchObject({ durationMin: 10, speedKmh: 4, inclinePct: 2 });
    expect(recommendCardio(session(30, 6, 5, 2), "beginner", "treadmill")).toMatchObject({ kind: "speed", speedKmh: 5.3 });
  });

  it("other machines start by time and never prescribe speed or incline", () => {
    for (const type of ["bike", "elliptical", "rower", "rope", "stairs", "other"] as const) {
      const rec = recommendCardio(null, "beginner", type);
      expect(rec).toMatchObject({ kind: "start", durationMin: TIMED_CARDIO_MINUTES[type].start, speedKmh: 0, inclinePct: 0 });
      expect(rec.reason).not.toMatch(/km\/h|inclinaci/);
    }
  });

  it("progresses the duration up to the goal, then keeps it and suggests more resistance", () => {
    expect(recommendCardio(session(20, 6), "beginner", "bike")).toMatchObject({ kind: "duration", durationMin: 22, speedKmh: 0, inclinePct: 0 });
    expect(recommendCardio(session(29), "beginner", "bike")).toMatchObject({ kind: "duration", durationMin: 30 });
    const top = recommendCardio(session(30), "beginner", "bike");
    expect(top).toMatchObject({ kind: "maintain", durationMin: 30, speedKmh: 0 });
    expect(top.reason).toContain("resistencia");
    // Trained athletes aim longer.
    expect(recommendCardio(session(30), "intermediate", "elliptical")).toMatchObject({ kind: "duration", durationMin: 33 });
  });

  it("rope aims short and steps by a minute", () => {
    expect(recommendCardio(session(3), "beginner", "rope")).toMatchObject({ kind: "duration", durationMin: 4 });
    expect(recommendCardio(session(10), "beginner", "rope")).toMatchObject({ kind: "maintain", durationMin: 10 });
  });

  it("respects effort: RPE 9 shortens, RPE 8 repeats", () => {
    expect(recommendCardio(session(20, 9), "beginner", "rower")).toMatchObject({ kind: "reduce", durationMin: 18, speedKmh: 0 });
    expect(recommendCardio(session(20, 8), "beginner", "stairs")).toMatchObject({ kind: "repeat", durationMin: 20 });
  });

  it("ignores a speed logged on a time-only machine", () => {
    expect(recommendCardio(session(20, 6, 25), "beginner", "bike")).toMatchObject({ speedKmh: 0, inclinePct: 0 });
  });
});
