/**
 * The batched readers behind the tab pages return exactly what the per-item readers return
 * (runs only with TEST_DATABASE_URL): recommendations and sessions for many exercises at once,
 * logged exercises over a date range, privacy settings of several users, and the week / today
 * plans built from them.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, onDate, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;
/** Monday of the pinned mesocycle: week 4 (deload) is 10-26…11-01. */
const ANCHOR = "2026-10-05";

describe.skipIf(!TEST_URL)("batched reads match the per-item reads (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let uid = "";
  let other = "";
  const ids: Record<string, string> = {};
  let progression: typeof import("@/server/progression/service");
  let workouts: typeof import("@/server/workouts/repository");
  let routines: typeof import("@/server/routines/service");
  let privacy: typeof import("@/server/social/privacy");

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    uid = await createTestUser("batch@example.com");
    other = await createTestUser("batch-other@example.com");
    await (await import("@/db/seed")).seed();

    const exercises = await import("@/server/exercises/service");
    const service = await import("@/server/workouts/service");
    // History older than the 7-day backdating window: logged on its own date.
    const logWorkout = (userId: string, input: import("@/server/schemas").LogWorkoutInput) =>
      onDate(input.performedOn!, () => service.logWorkout(userId, input));
    progression = await import("@/server/progression/service");
    workouts = await import("@/server/workouts/repository");
    routines = await import("@/server/routines/service");
    privacy = await import("@/server/social/privacy");

    const [bench] = await exercises.findExercises(uid, "Press de banca");
    const [squat] = await exercises.findExercises(uid, "Sentadilla");
    const [walk] = await exercises.findExercises(uid, "Caminata en cinta");
    const { exercise: row } = await exercises.createExercise(
      uid,
      { name: "Remo en lote", type: "strength", muscleGroup: "back", repMin: 8, repMax: 12, targetSets: 3 },
      "manual",
    );
    const { exercise: foreign } = await exercises.createExercise(
      other,
      { name: "Ejercicio ajeno", type: "strength", muscleGroup: "back", repMin: 8, repMax: 12, targetSets: 3 },
      "manual",
    );
    Object.assign(ids, { bench: bench!.id, squat: squat!.id, walk: walk!.id, row: row.id, foreign: foreign.id });

    await routines.createRoutine(uid, {
      name: "Rutina en lote",
      days: [
        {
          dayOfWeek: 1,
          title: "Empuje",
          exercises: [
            { exerciseId: ids.bench!, sets: 3, repMin: 6, repMax: 10 },
            { exerciseId: ids.walk!, sets: 1, repMin: 1, repMax: 1 },
          ],
        },
        {
          dayOfWeek: 3,
          title: "Pierna y espalda",
          exercises: [
            { exerciseId: ids.squat!, sets: 4, repMin: 5, repMax: 8 },
            { exerciseId: ids.row!, sets: 3, repMin: 8, repMax: 12 },
            // Same exercise with another range: its own recommendation.
            { exerciseId: ids.bench!, sets: 2, repMin: 10, repMax: 12 },
          ],
        },
        {
          dayOfWeek: 5,
          title: "Completo",
          exercises: [
            { exerciseId: ids.bench!, sets: 3, repMin: 6, repMax: 10 },
            { exerciseId: ids.row!, sets: 3, repMin: 8, repMax: 12 },
            { exerciseId: ids.walk!, sets: 1, repMin: 1, repMax: 1 },
          ],
        },
      ],
    });
    await db.execute(sql`update routines set cycle_start_date = ${ANCHOR} where active`);

    const strength = (exerciseId: string, weightKg: number, reps: number[]) => ({
      exerciseId,
      sets: reps.map((r) => ({ weightKg, reps: r, rpe: 8 })),
    });
    const cardio = (exerciseId: string, durationMin: number, speedKmh: number) => ({ exerciseId, durationMin, speedKmh, inclinePct: 1, rpe: 6 });
    // Several weeks of history, two logs on the same day, deload-week sessions and cardio.
    await logWorkout(uid, { performedOn: "2026-10-05", strength: [strength(ids.bench!, 40, [10, 10, 9]), strength(ids.squat!, 60, [8, 8, 8, 7])] });
    await logWorkout(uid, { performedOn: "2026-10-07", strength: [strength(ids.row!, 35, [12, 11, 10])], cardio: [cardio(ids.walk!, 20, 5)] });
    await logWorkout(uid, { performedOn: "2026-10-12", strength: [strength(ids.bench!, 42.5, [8, 8, 8])] });
    await logWorkout(uid, { performedOn: "2026-10-12", strength: [strength(ids.bench!, 42.5, [7])], cardio: [cardio(ids.walk!, 25, 5.2)] });
    await logWorkout(uid, { performedOn: "2026-10-14", strength: [strength(ids.squat!, 62.5, [8, 8, 8, 8]), strength(ids.row!, 37.5, [10, 10, 10])] });
    await logWorkout(uid, { performedOn: "2026-10-19", strength: [strength(ids.bench!, 45, [10, 10, 10])], cardio: [cardio(ids.walk!, 30, 5.5)] });
    await logWorkout(uid, { performedOn: "2026-10-19", cardio: [cardio(ids.walk!, 10, 4.5)] });
    await logWorkout(uid, { performedOn: "2026-10-26", strength: [strength(ids.bench!, 40, [6, 6])], cardio: [cardio(ids.walk!, 20, 5)] });
    await logWorkout(uid, { performedOn: "2026-10-28", strength: [strength(ids.row!, 35, [8, 8])] });
    // Another person's history never counts.
    await logWorkout(other, { performedOn: "2026-10-20", strength: [strength(ids.bench!, 100, [5, 5, 5])], cardio: [cardio(ids.walk!, 60, 7)] });
    await privacy.updatePrivacySettings(other, { shareRoutine: false, activityVisibility: "nobody" });
  });

  afterAll(async () => {
    await closeDb?.();
  });

  const exerciseKeys = ["bench", "squat", "row", "walk"] as const;

  it("strength and cardio sessions: one query per kind, same sessions as one query per exercise", async () => {
    for (const anchor of [null, ANCHOR]) {
      for (const limit of [1, 2, 3]) {
        const all = exerciseKeys.map((k) => ids[k]!);
        const strengthMap = await workouts.getStrengthSessionsByExercise(db, uid, all, limit, { skipDeloadWeeksOf: anchor });
        const cardioMap = await workouts.getCardioSessionsByExercise(db, uid, all, limit, { skipDeloadWeeksOf: anchor });
        for (const id of all) {
          const single = await workouts.getStrengthSessions(db, uid, id, limit, { skipDeloadWeeksOf: anchor });
          expect(strengthMap.get(id) ?? []).toEqual(single);
          const singleCardio = await workouts.getCardioSessions(db, uid, id, limit, { skipDeloadWeeksOf: anchor });
          expect(cardioMap.get(id) ?? []).toEqual(singleCardio);
        }
      }
    }
    // The same-day logs are merged into one session, like getStrengthSessions does.
    const bench = (await workouts.getStrengthSessionsByExercise(db, uid, [ids.bench!], 3)).get(ids.bench!)!;
    expect(bench.map((s) => s.performedOn)).toEqual(["2026-10-26", "2026-10-19", "2026-10-12"]);
    expect(bench[2]!.sets).toHaveLength(4);
  });

  it("recommendations: the batch equals one getRecommendation per item, in order", async () => {
    const items = [
      { exerciseId: ids.bench!, override: { sets: 3, repMin: 6, repMax: 10 } },
      { exerciseId: ids.walk! },
      { exerciseId: ids.squat!, override: { sets: 4, repMin: 5, repMax: 8 } },
      { exerciseId: ids.bench!, override: { sets: 2, repMin: 10, repMax: 12 } },
      { exerciseId: ids.row! },
    ];
    for (const date of ["2026-10-21", "2026-10-28", "2026-11-04"]) {
      const cycle = await progression.getCycleContext(uid);
      for (const options of [{ date }, { date, cycle }, { date, cycle: { anchorDate: null, experience: cycle.experience } }]) {
        const batch = await progression.getRecommendations(uid, items, options);
        const single = await Promise.all(items.map((i) => progression.getRecommendation(uid, i.exerciseId, i.override, options)));
        expect(batch).toEqual(single);
      }
    }
    expect(await progression.getRecommendations(uid, [])).toEqual([]);
  });

  it("recommendations fail like getRecommendation for a missing or someone else's exercise", async () => {
    const single = progression.getRecommendation(uid, ids.foreign!);
    await expect(single).rejects.toThrow("No encontré ese ejercicio.");
    await expect(progression.getRecommendations(uid, [{ exerciseId: ids.bench! }, { exerciseId: ids.foreign! }])).rejects.toThrow(
      "No encontré ese ejercicio.",
    );
    await expect(progression.getRecommendations(uid, [{ exerciseId: "not-an-id" }])).rejects.toThrow("No encontré ese ejercicio.");
  });

  it("logged exercises over a range equal one query per date", async () => {
    const byDate = await workouts.getExerciseIdsLoggedBetween(db, uid, "2026-10-05", "2026-10-28");
    for (let day = 5; day <= 28; day++) {
      const date = `2026-10-${String(day).padStart(2, "0")}`;
      const single = await workouts.getExerciseIdsLoggedOn(db, uid, date);
      expect([...(byDate.get(date) ?? [])].sort()).toEqual([...single].sort());
    }
    expect(byDate.has("2026-10-20")).toBe(false); // the other person's day
  });

  it("privacy settings of several users equal one read per user (missing rows → defaults)", async () => {
    const map = await privacy.getPrivacySettingsMap([uid, other, uid]);
    expect([...map.keys()]).toEqual([uid, other]);
    expect(map.get(uid)).toEqual(await privacy.getPrivacySettings(uid));
    expect(map.get(other)).toEqual(await privacy.getPrivacySettings(other));
    expect(map.get(other)).toMatchObject({ shareRoutine: false, activityVisibility: "nobody" });
    expect(await privacy.getPrivacySettingsMap([])).toEqual(new Map());
  });

  it("week plan: per-day logs and per-exercise recommendations as the per-item readers give them", async () => {
    const cycle = await progression.getCycleContext(uid);
    // A past week (deload week of cycle 1), the week that contains `date`, and a future week.
    for (const [date, weekOf] of [
      ["2026-10-28", "2026-10-28"],
      ["2026-10-28", "2026-10-19"],
      ["2026-10-14", "2026-10-21"],
    ] as const) {
      const week = await routines.getWeekPlan(uid, date, weekOf);
      expect(week).not.toBeNull();
      const phaseDate = week!.weekStart <= date && date <= week!.weekEnd ? date : week!.weekStart;
      for (const day of week!.days) {
        const logged = day.date <= date ? new Set(await workouts.getExerciseIdsLoggedOn(db, uid, day.date)) : new Set<string>();
        for (const item of day.items) {
          expect(item.doneToday).toBe(logged.has(item.exerciseId));
          const expected = await progression.getRecommendation(
            uid,
            item.exerciseId,
            { sets: item.sets, repMin: item.repMin, repMax: item.repMax },
            { date: phaseDate, cycle },
          );
          expect(item.recommendation).toEqual(expected);
        }
      }
    }
  });

  it("today plan: recommendations as getRecommendation gives them", async () => {
    const cycle = await progression.getCycleContext(uid);
    const plan = await routines.getTodayPlan(uid, "2026-10-28"); // Wednesday
    expect(plan?.items.map((i) => i.exerciseId)).toEqual([ids.squat, ids.row, ids.bench]);
    for (const item of plan!.items) {
      const expected = await progression.getRecommendation(
        uid,
        item.exerciseId,
        { sets: item.sets, repMin: item.repMin, repMax: item.repMax },
        { date: "2026-10-28", cycle },
      );
      expect(item.recommendation).toEqual(expected);
    }
    expect(plan!.items.find((i) => i.exerciseId === ids.row)?.doneToday).toBe(true);
  });
});
