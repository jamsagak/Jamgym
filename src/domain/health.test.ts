import { describe, expect, it } from "vitest";
import {
  activeMinutesByDate,
  civilDateString,
  classifyExerciseType,
  dataPointId,
  durationSeconds,
  findAppDuplicate,
  localDate,
  mapExerciseSession,
  restingHrByDate,
  sleepMinutesByDate,
  stepsByDate,
  toCivilDateTime,
  weightEntries,
  weightTrend,
  type AppLogCandidate,
  type GhReconciledDataPoint,
  type WatchSession,
} from "./health";

/** Shaped like the documented exercise data point (workouts page example). */
const run: GhReconciledDataPoint = {
  dataPointName: "users/me/dataTypes/exercise/dataPoints/3054085373369111216",
  exercise: {
    interval: {
      startTime: "2026-04-20T08:00:00Z",
      startUtcOffset: "7200s",
      endTime: "2026-04-20T08:35:00Z",
      endUtcOffset: "7200s",
      civilStartTime: { date: { year: 2026, month: 4, day: 20 }, time: { hours: 10 } },
    },
    exerciseType: "RUNNING",
    metricsSummary: {
      caloriesKcal: 380,
      distanceMillimeters: 5000000,
      steps: "6200",
      averagePaceSecondsPerMeter: 0.36,
      averageHeartRateBeatsPerMinute: "148",
    },
    displayName: "Run",
    activeDuration: "1800s",
  },
};

describe("parsers", () => {
  it("read int64 strings, durations, civil dates and data point ids", () => {
    expect(durationSeconds("1800s")).toBe(1800);
    expect(durationSeconds("12.5s")).toBe(12.5);
    expect(durationSeconds("abc")).toBeNull();
    expect(civilDateString({ date: { year: 2026, month: 3, day: 4 }, time: { hours: 7 } })).toBe("2026-03-04");
    expect(civilDateString({ year: 2026, month: 12 })).toBeNull();
    expect(toCivilDateTime("2026-03-04")).toEqual({ date: { year: 2026, month: 3, day: 4 }, time: {} });
    expect(localDate("2026-03-04T23:30:00Z", "3600s")).toBe("2026-03-05");
    expect(dataPointId("users/1234/dataTypes/exercise/dataPoints/abc-1")).toBe("abc-1");
    expect(dataPointId(undefined)).toBeNull();
  });
});

describe("exercise sessions", () => {
  it("map walking/running/biking/elliptical to seeded cardio, strength to note-only, others to null", () => {
    expect(classifyExerciseType("WALKING")).toEqual({ kind: "cardio", slug: "caminata-al-aire-libre" });
    expect(classifyExerciseType("TREADMILL_WALK")).toEqual({ kind: "cardio", slug: "caminata-en-cinta" });
    expect(classifyExerciseType("RUNNING")).toEqual({ kind: "cardio", slug: "correr-en-cinta" });
    expect(classifyExerciseType("STATIONARY_BIKE")).toEqual({ kind: "cardio", slug: "bicicleta-estatica" });
    expect(classifyExerciseType("BIKING")).toEqual({ kind: "cardio", slug: "bicicleta-estatica" });
    expect(classifyExerciseType("ELLIPTICAL")).toEqual({ kind: "cardio", slug: "eliptica" });
    expect(classifyExerciseType("STRENGTH_TRAINING")).toEqual({ kind: "strength" });
    expect(classifyExerciseType("YOGA")).toBeNull();
    expect(classifyExerciseType(undefined)).toBeNull();
  });

  it("uses active duration, distance, average HR and derives speed from distance when not reported", () => {
    const session = mapExerciseSession(run) as WatchSession & { kind: "cardio" };
    expect(session).toMatchObject({
      kind: "cardio",
      externalId: "3054085373369111216",
      exerciseSlug: "correr-en-cinta",
      performedOn: "2026-04-20",
      durationMin: 30,
      distanceKm: 5,
      speedKmh: 10,
      avgHeartRate: 148,
    });
    expect(session.endAt.toISOString()).toBe("2026-04-20T08:35:00.000Z");
  });

  it("prefers the reported average speed and clamps it to the app's limits", () => {
    const fast = structuredClone(run);
    fast.exercise!.metricsSummary!.averageSpeedMillimetersPerSecond = 2500; // 9 km/h
    expect(mapExerciseSession(fast)).toMatchObject({ speedKmh: 9 });
    fast.exercise!.metricsSummary!.averageSpeedMillimetersPerSecond = 50_000; // 180 km/h
    expect(mapExerciseSession(fast)).toMatchObject({ speedKmh: 40 });
  });

  it("falls back to the interval for duration and to the UTC offset for the date", () => {
    const p = structuredClone(run);
    delete p.exercise!.activeDuration;
    delete p.exercise!.interval!.civilStartTime;
    p.exercise!.metricsSummary = {};
    expect(mapExerciseSession(p)).toMatchObject({ durationMin: 35, performedOn: "2026-04-20", distanceKm: null, speedKmh: 0, avgHeartRate: null });
  });

  it("skips unknown types and invalid points", () => {
    expect(mapExerciseSession({ ...run, exercise: { ...run.exercise, exerciseType: "YOGA" } })).toEqual({ skip: "unknown_type" });
    expect(mapExerciseSession({ exercise: run.exercise })).toEqual({ skip: "invalid" });
    const backwards = structuredClone(run);
    backwards.exercise!.interval!.endTime = "2026-04-20T07:00:00Z";
    expect(mapExerciseSession(backwards)).toEqual({ skip: "invalid" });
  });

  it("maps strength sessions without sets", () => {
    const p = structuredClone(run);
    p.exercise!.exerciseType = "WEIGHTLIFTING";
    expect(mapExerciseSession(p)).toMatchObject({ kind: "strength", durationMin: 30, avgHeartRate: 148 });
  });
});

describe("dedup against app logs", () => {
  const session = mapExerciseSession(run) as WatchSession;
  const at = (iso: string, extra: Partial<AppLogCandidate> = {}): AppLogCandidate => ({
    id: "c1",
    workoutId: "w1",
    exerciseSlug: "correr-en-cinta",
    loggedAt: new Date(iso),
    kind: "cardio",
    performedOn: "2026-04-20",
    ...extra,
  });

  it("links a same-exercise app log saved within ±30 min of the session", () => {
    expect(findAppDuplicate(session, [at("2026-04-20T08:40:00Z")])?.id).toBe("c1");
    expect(findAppDuplicate(session, [at("2026-04-20T09:05:00Z")])?.id).toBe("c1");
    expect(findAppDuplicate(session, [at("2026-04-20T07:30:00Z")])?.id).toBe("c1");
  });

  it("does not link other exercises or logs outside the window", () => {
    expect(findAppDuplicate(session, [at("2026-04-20T09:06:00Z")])).toBeNull();
    expect(findAppDuplicate(session, [at("2026-04-20T07:29:00Z")])).toBeNull();
    expect(findAppDuplicate(session, [at("2026-04-20T08:40:00Z", { exerciseSlug: "eliptica" })])).toBeNull();
  });

  it("links a watch strength session to an app strength workout of the same day", () => {
    const strength = { ...session, kind: "strength" } as WatchSession;
    const app = at("2026-04-20T18:00:00Z", { kind: "strength", exerciseSlug: null, id: "w9", workoutId: "w9" });
    expect(findAppDuplicate(strength, [app])?.workoutId).toBe("w9");
    expect(findAppDuplicate(strength, [{ ...app, performedOn: "2026-04-21" }])).toBeNull();
  });
});

describe("daily metrics", () => {
  it("reads steps and active minutes from daily rollups (moderate + vigorous only)", () => {
    const steps = stepsByDate([
      { civilStartTime: { date: { year: 2026, month: 7, day: 28 }, time: {} }, steps: { countSum: "8430" } },
      { civilStartTime: { date: { year: 2026, month: 7, day: 29 }, time: {} }, steps: {} },
    ]);
    expect([...steps]).toEqual([["2026-07-28", 8430]]);
    const active = activeMinutesByDate([
      {
        civilStartTime: { date: { year: 2026, month: 7, day: 28 } },
        activeMinutes: {
          activeMinutesRollupByActivityLevel: [
            { activityLevel: "LIGHT", activeMinutesSum: "50" },
            { activityLevel: "MODERATE", activeMinutesSum: "20" },
            { activityLevel: "VIGOROUS", activeMinutesSum: "12" },
          ],
        },
      },
    ]);
    expect(active.get("2026-07-28")).toBe(32);
  });

  it("assigns sleep to the wake-up day, skips naps and adds split nights", () => {
    const night = (end: number, asleep: string, nap = false): GhReconciledDataPoint => ({
      sleep: {
        interval: {
          startTime: "2026-03-03T22:00:00Z",
          endTime: "2026-03-04T06:00:00Z",
          civilEndTime: { date: { year: 2026, month: 3, day: end }, time: { hours: 6 } },
        },
        summary: { minutesAsleep: asleep },
        metadata: { nap },
      },
    });
    const sleep = sleepMinutesByDate([night(4, "300"), night(4, "107"), night(4, "45", true), night(5, "420")]);
    expect(sleep.get("2026-03-04")).toBe(407);
    expect(sleep.get("2026-03-05")).toBe(420);
  });

  it("reads resting heart rate and weights (grams → kg, sane range only)", () => {
    const hr = restingHrByDate([{ dailyRestingHeartRate: { date: { year: 2026, month: 3, day: 4 }, beatsPerMinute: "58" } }]);
    expect(hr.get("2026-03-04")).toBe(58);
    const weights = weightEntries([
      {
        dataPointName: "users/me/dataTypes/weight/dataPoints/w-1",
        weight: { sampleTime: { physicalTime: "2026-03-04T07:00:00Z", civilTime: { date: { year: 2026, month: 3, day: 4 } } }, weightGrams: 81500 },
      },
      { weight: { sampleTime: { physicalTime: "2026-03-05T07:00:00Z", utcOffset: "0s" }, weightGrams: 81200 } },
      { weight: { sampleTime: { physicalTime: "2026-03-06T07:00:00Z" }, weightGrams: 5 } },
    ]);
    expect(weights).toEqual([
      { externalId: "w-1", measuredOn: "2026-03-04", weightKg: 81.5 },
      { externalId: "t:2026-03-05T07:00:00Z", measuredOn: "2026-03-05", weightKg: 81.2 },
    ]);
  });
});

describe("weight trend", () => {
  it("compares the latest weigh-in with the last one at least 7 and 30 days older", () => {
    const trend = weightTrend([
      { measuredOn: "2026-03-20", weightKg: 80 },
      { measuredOn: "2026-02-10", weightKg: 83 },
      { measuredOn: "2026-03-10", weightKg: 81 },
      { measuredOn: "2026-03-15", weightKg: 80.6 },
    ]);
    // 03-15 is 5 days back (within 7 ± 2); 02-10 is 38 days back (not "30 días").
    expect(trend).toEqual({
      latestKg: 80,
      latestOn: "2026-03-20",
      change7dKg: -0.6,
      change30dKg: null,
      change7d: { kg: -0.6, days: 5, onTarget: true },
      change30d: { kg: -3, days: 38, onTarget: false },
      entries: 4,
    });
    expect(weightTrend([{ measuredOn: "2026-03-20", weightKg: 80 }])).toMatchObject({ change7dKg: null, change30dKg: null, change7d: null });
    expect(weightTrend([])).toBeNull();
  });

  it("compares against the weigh-in closest to 7 days ago, and says the real span otherwise (BHC-04)", () => {
    // Only an 11-day-old weigh-in: not a "7 días" change.
    const sparse = weightTrend([
      { measuredOn: "2026-03-09", weightKg: 81 },
      { measuredOn: "2026-03-20", weightKg: 80 },
    ]);
    expect(sparse).toMatchObject({ change7dKg: null, change7d: { kg: -1, days: 11, onTarget: false }, change30d: null });

    // Weekly weigh-ins: exactly 7 and 28 days back.
    const weekly = weightTrend([
      { measuredOn: "2026-02-20", weightKg: 84 },
      { measuredOn: "2026-02-27", weightKg: 83 },
      { measuredOn: "2026-03-06", weightKg: 82 },
      { measuredOn: "2026-03-13", weightKg: 81 },
      { measuredOn: "2026-03-20", weightKg: 80.5 },
    ]);
    expect(weekly).toMatchObject({ change7dKg: -0.5, change30dKg: -3.5, change7d: { days: 7 }, change30d: { days: 28, onTarget: true } });

    // Several weigh-ins on one day: the last one of the day counts.
    expect(
      weightTrend([
        { measuredOn: "2026-03-13", weightKg: 90 },
        { measuredOn: "2026-03-13", weightKg: 81 },
        { measuredOn: "2026-03-20", weightKg: 80 },
      ])?.change7dKg,
    ).toBe(-1);
  });
});
