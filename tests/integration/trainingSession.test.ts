/**
 * Guided training mode against a real Postgres (runs only with TEST_DATABASE_URL).
 * One session spanning several exercises must be ONE workouts row with every set,
 * award achievements on each append, feed the progression engine and support undo.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_TABLES, createTestUser } from "./helpers";
import { addDays, isoDayOfWeek } from "@/domain/dates";

const TEST_URL = process.env.TEST_DATABASE_URL;
/** The athlete every call acts as (services take the user id first). */
let uid = "";

describe.skipIf(!TEST_URL)("guided training session (service layer, real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let date: string;
  let s: {
    findExercises: typeof import("@/server/exercises/service").findExercises;
    createRoutine: typeof import("@/server/routines/service").createRoutine;
    getTrainingPlan: typeof import("@/server/training/service").getTrainingPlan;
    getSessionSummary: typeof import("@/server/training/service").getSessionSummary;
    finishWorkoutSession: typeof import("@/server/training/service").finishWorkoutSession;
    logSessionExercise: typeof import("@/server/workouts/service").logSessionExercise;
    logWorkout: typeof import("@/server/workouts/service").logWorkout;
    deleteLastWorkout: typeof import("@/server/workouts/service").deleteLastWorkout;
    getRecommendation: typeof import("@/server/progression/service").getRecommendation;
    getAthleteSummary: typeof import("@/server/athlete/service").getAthleteSummary;
    listAchievements: typeof import("@/server/gamification/service").listAchievements;
  };
  const ids: Record<string, string> = {};

  const count = async (table: string) => {
    const [row] = await db.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${table}`));
    return row?.n ?? 0;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await db.execute(
      sql.raw(`truncate table ${ALL_TABLES} restart identity cascade`),
    );
    uid = await createTestUser("athlete@example.com");
    await (await import("@/db/seed")).seed();
    date = (await import("@/server/clock")).today();

    const exercises = await import("@/server/exercises/service");
    const training = await import("@/server/training/service");
    const workouts = await import("@/server/workouts/service");
    s = {
      findExercises: exercises.findExercises,
      createRoutine: (await import("@/server/routines/service")).createRoutine,
      getTrainingPlan: training.getTrainingPlan,
      getSessionSummary: training.getSessionSummary,
      finishWorkoutSession: training.finishWorkoutSession,
      logSessionExercise: workouts.logSessionExercise,
      logWorkout: workouts.logWorkout,
      deleteLastWorkout: workouts.deleteLastWorkout,
      getRecommendation: (await import("@/server/progression/service")).getRecommendation,
      getAthleteSummary: (await import("@/server/athlete/service")).getAthleteSummary,
      listAchievements: (await import("@/server/gamification/service")).listAchievements,
    };
    for (const [key, name] of [
      ["squat", "Sentadilla"],
      ["bench", "Press de banca"],
      ["curl", "Curl femoral"],
      ["walk", "Caminata en cinta"],
    ] as const) {
      const [found] = await s.findExercises(uid, name);
      ids[key] = found!.id;
    }
    // Every day is a training day, so "today" always has a routine day.
    await s.createRoutine(uid, {
      name: "Pierna y empuje",
      days: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        dayOfWeek,
        title: "Pierna y pecho",
        exercises: [
          { exerciseId: ids.squat!, sets: 3, repMin: 5, repMax: 8 },
          { exerciseId: ids.bench!, sets: 3, repMin: 6, repMax: 10 },
          { exerciseId: ids.curl!, sets: 3, repMin: 10, repMax: 15 },
          { exerciseId: ids.walk!, sets: 1, repMin: 1, repMax: 1 },
        ],
      })),
    });
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("prepares the day: prescriptions, day-specific warm-up and duration estimate", async () => {
    const plan = await s.getTrainingPlan(uid, isoDayOfWeek(date), date);
    expect(plan?.title).toBe("Pierna y pecho");
    expect(plan?.isToday).toBe(true);
    expect(plan?.items.map((i) => i.name)).toEqual(["Sentadilla", "Press de banca", "Curl femoral", "Caminata en cinta"]);
    // No history yet: weights unknown → no ramp-up sets, but leg drills come first.
    expect(plan?.warmUp.rampUp).toBeNull();
    expect(plan?.warmUp.drills[0]?.id).toBe("leg_swings");
    expect(plan?.warmUp.cardio.name).toBe("Caminata en cinta suave");
    expect(plan?.items[0]).toMatchObject({ compound: true, restSec: 90 }); // goal "general": 60–90 s
    expect(plan?.items[2]).toMatchObject({ compound: false, restSec: 60 });
    expect(plan?.estimatedMinutes).toBeGreaterThan(20);
  });

  it("one session over several exercises is ONE workout with every set; achievements on each append", async () => {
    const first = await s.logSessionExercise(uid, {
      title: "Pierna y pecho",
      strength: { exerciseId: ids.squat!, sets: [8, 8, 8].map((reps) => ({ weightKg: 60, reps, rpe: 8 })) },
    });
    expect(first.title).toBe("Pierna y pecho");
    expect(first.unlocked.map((a) => a.code)).toEqual(
      expect.arrayContaining(["workouts:1", `pr_weight:${ids.squat}:60`]),
    );

    const second = await s.logSessionExercise(uid, {
      workoutId: first.workoutId,
      strength: { exerciseId: ids.bench!, sets: [10, 10, 10].map((reps) => ({ weightKg: 40, reps })) },
    });
    expect(second.workoutId).toBe(first.workoutId);
    const secondCodes = second.unlocked.map((a) => a.code);
    expect(secondCodes).toContain(`pr_weight:${ids.bench}:40`);
    expect(secondCodes.some((c) => c.startsWith("workouts:"))).toBe(false);

    const third = await s.logSessionExercise(uid, {
      workoutId: first.workoutId,
      cardio: { exerciseId: ids.walk!, durationMin: 12, speedKmh: 5, inclinePct: 2, rpe: 6 },
    });
    expect(third.unlocked.map((a) => a.code)).toContain(`pr_cardio_duration:${ids.walk}:12`);

    expect(await count("workouts")).toBe(1);
    expect(await count("strength_sets")).toBe(6);
    expect(await count("cardio_logs")).toBe(1);

    const summary = await s.getSessionSummary(uid, first.workoutId);
    expect(summary).toMatchObject({ totalSets: 6, volumeKg: 3 * 8 * 60 + 3 * 10 * 40, streak: 1 });
    expect(summary.exercises.map((e) => [e.name, e.sets])).toEqual([
      ["Sentadilla", 3],
      ["Press de banca", 3],
      ["Caminata en cinta", 0],
    ]);
    expect(summary.achievements.filter((a) => a.record).length).toBeGreaterThanOrEqual(3);
    const achievementXp = summary.achievements.reduce((sum, a) => sum + a.xp, 0);
    expect(summary.xpGained).toBe(first.xpGained + second.xpGained + third.xpGained + achievementXp);
    expect(summary.nextSession).toMatchObject({ date: addDays(date, 1), title: "Pierna y pecho", exercises: 4 });
  });

  it("progression afterwards treats the session as one session per exercise", async () => {
    // Squat 5–8: 3×8 at 60 kg → 62.5 kg × 5. Bench 6–10: 3×10 at 40 kg → 42.5 kg × 6.
    const squat = await s.getRecommendation(uid, ids.squat!, { sets: 3, repMin: 5, repMax: 8 });
    expect(squat.recommendation).toMatchObject({ reasonCode: "increase", weightKg: 62.5, targetReps: 5 });
    const bench = await s.getRecommendation(uid, ids.bench!, { sets: 3, repMin: 6, repMax: 10 });
    expect(bench.recommendation).toMatchObject({ reasonCode: "increase", weightKg: 42.5, targetReps: 6 });

    // The plan now ramps up to the new squat weight.
    const plan = await s.getTrainingPlan(uid, isoDayOfWeek(date), date);
    expect(plan?.warmUp.rampUp).toMatchObject({ exerciseName: "Sentadilla", workingWeightKg: 62.5 });
    expect(plan?.items.filter((i) => i.doneToday).map((i) => i.name)).toEqual([
      "Sentadilla",
      "Press de banca",
      "Caminata en cinta",
    ]);
  });

  it("an extra set appends with the next set number; undo removes only that last log", async () => {
    const workoutId = (await s.getAthleteSummary(uid)).lastSession!.workoutId;
    const extra = await s.logSessionExercise(uid, {
      workoutId,
      strength: { exerciseId: ids.squat!, sets: [{ weightKg: 65, reps: 5, rpe: 9 }] },
    });
    expect(extra.unlocked.map((a) => a.code)).toContain(`pr_weight:${ids.squat}:65`);
    const [row] = await db.execute<{ n: number }>(
      sql`select max(set_number)::int as n from strength_sets where workout_id = ${workoutId} and exercise_id = ${ids.squat}`,
    );
    expect(row?.n).toBe(4);

    const undone = await s.deleteLastWorkout(uid);
    expect(undone).toMatchObject({ workoutId, partial: true, strengthSets: 1, cardioEntries: 0, exercises: ["Sentadilla"] });
    expect(await count("workouts")).toBe(1);
    expect(await count("strength_sets")).toBe(6);
    const codes = (await s.listAchievements(uid)).map((a) => a.code);
    expect(codes).not.toContain(`pr_weight:${ids.squat}:65`);
    expect(codes).toEqual(expect.arrayContaining([`pr_weight:${ids.squat}:60`, `pr_weight:${ids.bench}:40`, "workouts:1"]));
  });

  it("finishing saves the note; the coach sees the streak and the last session", async () => {
    const workoutId = (await s.getAthleteSummary(uid)).lastSession!.workoutId;
    const summary = await s.finishWorkoutSession(uid, { workoutId, notes: "Muy bien, la sentadilla fluyó" });
    expect(summary.notes).toBe("Muy bien, la sentadilla fluyó");

    const athlete = await s.getAthleteSummary(uid);
    expect(athlete.totalWorkouts).toBe(1);
    expect(athlete.streak).toBe(1);
    expect(athlete.lastSession).toMatchObject({ workoutId, totalSets: 6, notes: "Muy bien, la sentadilla fluyó" });
  });

  it("validates the input: exactly one exercise, an existing workout, the right type", async () => {
    await expect(
      s.logSessionExercise(uid, {
        strength: { exerciseId: ids.squat!, sets: [{ weightKg: 60, reps: 5 }] },
        cardio: { exerciseId: ids.walk!, durationMin: 10, speedKmh: 4, inclinePct: 0 },
      }),
    ).rejects.toThrow();
    await expect(
      s.logSessionExercise(uid, {
        workoutId: "00000000-0000-4000-8000-000000000000",
        strength: { exerciseId: ids.squat!, sets: [{ weightKg: 60, reps: 5 }] },
      }),
    ).rejects.toThrow(/ya no existe/);
    await expect(
      s.logSessionExercise(uid, { strength: { exerciseId: ids.walk!, sets: [{ weightKg: 10, reps: 10 }] } }),
    ).rejects.toThrow(/cardio/);
    expect(await count("workouts")).toBe(1);
  });

  it("streak milestones unlock once, idempotently, and a missed day resets the streak", async () => {
    // Pretend the routine started 10 days ago and the athlete trained the two previous days.
    await db.execute(sql`update routines set created_at = now() - interval '10 days'`);
    await s.logWorkout(uid, { performedOn: addDays(date, -1), strength: [{ exerciseId: ids.curl!, sets: [{ weightKg: 20, reps: 12 }] }] });
    const streak3 = await s.logWorkout(uid, {
      performedOn: addDays(date, -2),
      strength: [{ exerciseId: ids.curl!, sets: [{ weightKg: 20, reps: 12 }] }],
    });
    expect(streak3.unlocked.map((a) => a.code)).toContain("streak:3");
    expect((await s.getAthleteSummary(uid)).streak).toBe(3);

    const again = await s.logWorkout(uid, { strength: [{ exerciseId: ids.curl!, sets: [{ weightKg: 20, reps: 12 }] }] });
    expect(again.unlocked.some((a) => a.code.startsWith("streak:"))).toBe(false);

    // Day -3 was a missed scheduled day: the streak stays at 3 (today, -1, -2).
    expect((await s.getAthleteSummary(uid)).streak).toBe(3);
  });
});
