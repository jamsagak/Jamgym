import { describe, expect, it } from "vitest";
import {
  bestTrainingStreakInRange,
  buildWrappedSlides,
  countLabel,
  formatTonnage,
  hasWrappedActivity,
  parsePreviewYear,
  summaryStats,
  targetWeightStatus,
  tonnageComparison,
  tonnageQuip,
  trainingQuip,
  visitsQuip,
  wrappedShareText,
  FIRST_WRAPPED_YEAR,
  wrappedYearFor,
  yearRange,
  type WrappedData,
} from "./wrapped";

const GYM = "TNT Deluxe";

/** A full year with data on every slide. */
function fullYear(overrides: Partial<WrappedData> = {}): WrappedData {
  return {
    year: 2026,
    visits: { total: 100, bestMonth: { month: 3, visits: 14 }, bestStreakWeeks: 12 },
    training: { days: 120, sets: 2400, cardioMinutes: 900, tonnageKg: 200_000 },
    favoriteExercise: { name: "Sentadilla", sets: 300 },
    topMuscleGroup: { group: "legs", sets: 700 },
    records: { count: 18, heaviest: { exerciseName: "Peso muerto", weightKg: 140, reps: 3 } },
    body: { startKg: 82, endKg: 76, weighIns: 20, targetKg: 76 },
    bestTrainingStreak: 25,
    xp: { earned: 45_000, level: 31 },
    partner: { name: "Ana", sessions: 9 },
    ...overrides,
  };
}

/** A year with nothing logged. */
function emptyYear(): WrappedData {
  return {
    year: 2026,
    visits: { total: 0, bestMonth: null, bestStreakWeeks: 0 },
    training: { days: 0, sets: 0, cardioMinutes: 0, tonnageKg: 0 },
    favoriteExercise: null,
    topMuscleGroup: null,
    records: { count: 0, heaviest: null },
    body: null,
    bestTrainingStreak: 0,
    xp: { earned: 0, level: 0 },
    partner: null,
  };
}

describe("wrappedYearFor", () => {
  it("opens on December 1 for the same year", () => {
    expect(wrappedYearFor("2027-12-01")).toBe(2027);
    expect(wrappedYearFor("2027-12-13")).toBe(2027);
    expect(wrappedYearFor("2027-12-31")).toBe(2027);
  });
  it("keeps the previous year through January 31", () => {
    expect(wrappedYearFor("2028-01-01")).toBe(2027);
    expect(wrappedYearFor("2028-01-31")).toBe(2027);
  });
  it("starts with the first full year of data (2027)", () => {
    expect(FIRST_WRAPPED_YEAR).toBe(2027);
    expect(wrappedYearFor("2026-12-13")).toBeNull();
    expect(wrappedYearFor("2027-01-15")).toBeNull();
  });
  it("is closed the rest of the year", () => {
    expect(wrappedYearFor("2028-02-01")).toBeNull();
    expect(wrappedYearFor("2027-11-30")).toBeNull();
    expect(wrappedYearFor("2027-06-15")).toBeNull();
    expect(wrappedYearFor("nope")).toBeNull();
  });
});

describe("yearRange and parsePreviewYear", () => {
  it("covers the calendar year", () => {
    expect(yearRange(2026)).toEqual({ start: "2026-01-01", end: "2026-12-31" });
  });
  it("accepts only plausible four-digit years", () => {
    expect(parsePreviewYear("2025")).toBe(2025);
    expect(parsePreviewYear(undefined)).toBeNull();
    expect(parsePreviewYear("25")).toBeNull();
    expect(parsePreviewYear("1999")).toBeNull();
    expect(parsePreviewYear("2025abc")).toBeNull();
  });
});

describe("quips", () => {
  it("scales the visits line to the number", () => {
    expect(visitsQuip(1)).toBe("Cada visita cuenta.");
    expect(visitsQuip(19)).toBe("Cada visita cuenta.");
    expect(visitsQuip(20)).toBe("Ya se te hizo costumbre.");
    expect(visitsQuip(50)).toBe("Nada mal.");
    expect(visitsQuip(100)).toBe("Eres parte del mobiliario.");
    expect(visitsQuip(199)).toBe("Eres parte del mobiliario.");
    expect(visitsQuip(200)).toBe("¿Vives aquí?");
  });
  it("scales the training and tonnage lines", () => {
    expect(trainingQuip(10)).toBe("Cada entrenamiento suma.");
    expect(trainingQuip(50)).toBe("La constancia te queda bien.");
    expect(trainingQuip(150)).toBe("Constancia de otro nivel.");
    expect(tonnageQuip(500)).toBe("Cada kilo suma.");
    expect(tonnageQuip(1_000)).toBe("Pura fuerza.");
    expect(tonnageQuip(10_000)).toBe("Nivel titán.");
    expect(tonnageQuip(100_000)).toBe("Eres una grúa humana.");
  });
});

describe("countLabel", () => {
  it("pluralizes and groups thousands", () => {
    expect(countLabel(1, "vez", "veces")).toBe("1 vez");
    expect(countLabel(2, "vez", "veces")).toBe("2 veces");
    expect(countLabel(0, "vez", "veces")).toBe("0 veces");
    expect(countLabel(1234, "serie", "series")).toBe("1.234 series");
  });
});

describe("formatTonnage", () => {
  it("shows kilos under a ton", () => {
    expect(formatTonnage(850)).toEqual({ value: "850", unit: "kg" });
    expect(formatTonnage(0)).toEqual({ value: "0", unit: "kg" });
    expect(formatTonnage(Number.NaN)).toEqual({ value: "0", unit: "kg" });
  });
  it("shows tons with one decimal comma, singular at exactly one", () => {
    expect(formatTonnage(1_000)).toEqual({ value: "1", unit: "tonelada" });
    expect(formatTonnage(999.6)).toEqual({ value: "1", unit: "tonelada" });
    expect(formatTonnage(2_440)).toEqual({ value: "2,4", unit: "toneladas" });
    expect(formatTonnage(12_000)).toEqual({ value: "12", unit: "toneladas" });
  });
  it("shows whole tons from 100 t, grouped", () => {
    expect(formatTonnage(123_456)).toEqual({ value: "123", unit: "toneladas" });
    expect(formatTonnage(1_234_567)).toEqual({ value: "1.235", unit: "toneladas" });
  });
});

describe("tonnageComparison", () => {
  it("uses the heaviest reference reached", () => {
    expect(tonnageComparison(1_500)).toBe("Como levantar un auto.");
    expect(tonnageComparison(3_000)).toBe("Como levantar 2 autos.");
    expect(tonnageComparison(52_000)).toBe("Como levantar 8,7 elefantes africanos.");
    expect(tonnageComparison(300_000)).toBe("Como levantar 2 ballenas azules.");
    expect(tonnageComparison(1_650_000)).toBe("Como levantar 11 ballenas azules.");
  });
  it("covers small totals and nothing under the lightest reference", () => {
    expect(tonnageComparison(450)).toBe("Como levantar un piano de cola.");
    expect(tonnageComparison(250)).toBe("Como levantar 2,5 refrigeradores.");
    expect(tonnageComparison(99)).toBeNull();
  });
});

describe("targetWeightStatus", () => {
  it("losing: reached at (or within tolerance of) the target", () => {
    expect(targetWeightStatus(82, 76, 76)).toEqual({ reached: true, progress: 1 });
    expect(targetWeightStatus(82, 76.4, 76)).toEqual({ reached: true, progress: 1 });
    expect(targetWeightStatus(82, 79, 76)).toEqual({ reached: false, progress: 0.5 });
    expect(targetWeightStatus(82, 84, 76)).toEqual({ reached: false, progress: 0 });
  });
  it("gaining: the other direction", () => {
    expect(targetWeightStatus(60, 65, 65)).toEqual({ reached: true, progress: 1 });
    expect(targetWeightStatus(60, 62, 65).reached).toBe(false);
    expect(targetWeightStatus(60, 62, 65).progress).toBeCloseTo(0.4);
  });
  it("keeping: a target at the starting weight is reached when the year ends close to it", () => {
    expect(targetWeightStatus(70, 70.8, 70)).toEqual({ reached: true, progress: null });
    expect(targetWeightStatus(70, 72, 70)).toEqual({ reached: false, progress: null });
  });
});

describe("bestTrainingStreakInRange", () => {
  // Monday/Wednesday/Friday routine since 2026-01-05 (a Monday).
  const base = { scheduledDays: [1, 3, 5], routineStartedOn: "2026-01-05" };

  it("finds the longest streak inside the range, not the current one", () => {
    // Two full weeks (6 sessions), a missed week, then one session.
    const trainedDates = ["2026-01-05", "2026-01-07", "2026-01-09", "2026-01-12", "2026-01-14", "2026-01-16", "2026-01-26"];
    expect(bestTrainingStreakInRange({ ...base, trainedDates }, "2026-01-01", "2026-12-31")).toBe(6);
  });
  it("ignores trained dates outside the range", () => {
    const trainedDates = ["2026-01-05", "2026-01-07", "2026-01-09"];
    expect(bestTrainingStreakInRange({ ...base, trainedDates }, "2027-01-01", "2027-12-31")).toBe(0);
  });
  it("is 0 without training", () => {
    expect(bestTrainingStreakInRange({ ...base, trainedDates: [] }, "2026-01-01", "2026-12-31")).toBe(0);
  });
});

describe("buildWrappedSlides", () => {
  it("has every slide, in story order, when every number exists", () => {
    const slides = buildWrappedSlides(fullYear(), GYM);
    expect(slides.map((s) => s.id)).toEqual(["intro", "visits", "training", "tonnage", "favorites", "records", "body", "streaks", "social", "summary"]);
    expect(slides[0]!.title).toBe("Tu 2026 en TNT Deluxe");
    expect(slides.at(-1)!.title).toBe("Gracias por entrenar con nosotros");
  });

  it("writes the owner's examples", () => {
    const slides = buildWrappedSlides(fullYear(), GYM);
    const byId = Object.fromEntries(slides.map((s) => [s.id, s]));
    expect(byId.visits!.title).toBe("Visitaste TNT Deluxe 100 veces este año");
    expect(byId.visits!.quip).toBe("Eres parte del mobiliario.");
    expect(byId.visits!.stats).toEqual([
      { label: "Tu mejor mes", value: "marzo · 14 visitas" },
      { label: "Tu mejor racha de asistencia", value: "12 semanas" },
    ]);
    expect(byId.tonnage!.title).toBe("Levantaste 200 toneladas en todo el año");
    expect(byId.tonnage!.stats[0]!.value).toBe("Como levantar 1,3 ballenas azules.");
    expect(byId.body!.title).toBe("Llegaste a tu peso meta");
    expect(byId.records!.stats[0]!.value).toBe("140 kg × 3 en Peso muerto");
    expect(byId.social!.title).toBe("Entrenaste 9 veces con Ana");
    expect(byId.streaks!.title).toBe("Ganaste 45.000 XP este año");
  });

  it("is empty when there is nothing to recap", () => {
    expect(hasWrappedActivity(emptyYear())).toBe(false);
    expect(buildWrappedSlides(emptyYear(), GYM)).toEqual([]);
  });

  it("skips slides without data (a member who only visits the gym)", () => {
    const data = { ...emptyYear(), visits: { total: 1, bestMonth: { month: 12, visits: 1 }, bestStreakWeeks: 0 }, xp: { earned: 10, level: 0 } };
    const slides = buildWrappedSlides(data, GYM);
    expect(slides.map((s) => s.id)).toEqual(["intro", "visits", "streaks", "summary"]);
    expect(slides[1]!.title).toBe("Visitaste TNT Deluxe 1 vez este año");
    expect(slides[1]!.hero).toEqual({ value: "1", unit: "visita" });
    expect(slides[1]!.stats).toEqual([{ label: "Tu mejor mes", value: "diciembre · 1 visita" }]);
  });

  it("skips the body slide with a single weigh-in and keeps body copy neutral", () => {
    expect(buildWrappedSlides(fullYear({ body: { startKg: 80, endKg: 80, weighIns: 1, targetKg: 70 } }), GYM).some((s) => s.id === "body")).toBe(false);
    const gained = buildWrappedSlides(fullYear({ body: { startKg: 70, endKg: 72.5, weighIns: 3, targetKg: null } }), GYM).find((s) => s.id === "body")!;
    expect(gained.title).toBe("Subiste 2,5 kg este año");
    expect(gained.quip).toBe("Tu cuerpo, tu ritmo.");
    expect(gained.hero).toBeUndefined();
    const halfway = buildWrappedSlides(fullYear({ body: { startKg: 90, endKg: 85, weighIns: 3, targetKg: 80 } }), GYM).find((s) => s.id === "body")!;
    expect(halfway.title).toBe("Bajaste 5 kg este año");
    expect(halfway.quip).toBe("Ya recorriste más de la mitad del camino.");
    const steady = buildWrappedSlides(fullYear({ body: { startKg: 70, endKg: 70, weighIns: 3, targetKg: null } }), GYM).find((s) => s.id === "body")!;
    expect(steady.title).toBe("Te mantuviste estable todo el año");
  });

  it("falls back to the heaviest lift and the muscle group when only those exist", () => {
    const data = fullYear({ records: { count: 0, heaviest: { exerciseName: "Press de banca", weightKg: 82.5, reps: 5 } }, favoriteExercise: null });
    const slides = buildWrappedSlides(data, GYM);
    expect(slides.find((s) => s.id === "records")!.hero).toEqual({ value: "82,5", unit: "kg" });
    expect(slides.find((s) => s.id === "favorites")!.title).toBe("Lo que más entrenaste: Piernas");
  });

  it("skips tonnage for bodyweight-only training and social without a partner", () => {
    const slides = buildWrappedSlides(fullYear({ training: { days: 3, sets: 9, cardioMinutes: 0, tonnageKg: 0 }, partner: null }), GYM);
    const ids = slides.map((s) => s.id);
    expect(ids).not.toContain("tonnage");
    expect(ids).not.toContain("social");
    expect(slides.find((s) => s.id === "training")!.stats).toEqual([{ label: "Series de fuerza", value: "9" }]);
  });
});

describe("summary and share text", () => {
  it("lists only numbers with data", () => {
    expect(summaryStats(fullYear()).map((s) => s.label)).toEqual(["Visitas", "Días entrenados", "Levantado", "Récords", "Mejor racha", "XP ganada"]);
    expect(summaryStats(fullYear()).find((s) => s.label === "Levantado")!.value).toBe("200 t");
    expect(summaryStats({ ...emptyYear(), training: { days: 2, sets: 0, cardioMinutes: 30, tonnageKg: 0 } })).toEqual([
      { label: "Días entrenados", value: "2" },
    ]);
  });
  it("builds a share text without personal data", () => {
    expect(wrappedShareText(fullYear(), GYM)).toBe(
      "Mi 2026 en TNT Deluxe: 100 visitas, 120 días de entrenamiento, 200 toneladas levantadas, 18 récords personales. ¡Mira tu Wrapped!",
    );
    expect(wrappedShareText({ ...emptyYear(), training: { days: 1, sets: 3, cardioMinutes: 0, tonnageKg: 500 } }, GYM)).toBe(
      "Mi 2026 en TNT Deluxe: 1 día de entrenamiento, 500 kg levantados. ¡Mira tu Wrapped!",
    );
  });
});
