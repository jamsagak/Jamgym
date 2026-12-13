/**
 * Correcting saved sets of a guided session (TR-13) against a real Postgres (runs only with
 * TEST_DATABASE_URL): edits and deletes address sets by their client keys, are idempotent,
 * and bring XP and the achievements tied to the workout in line with the sets that remain.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, onDate, truncateTables } from "./helpers";
import { addDays } from "@/domain/dates";

const TEST_URL = process.env.TEST_DATABASE_URL;
let uid = "";

describe.skipIf(!TEST_URL)("guided session corrections (service layer, real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let date: string;
  let s: {
    findExercises: typeof import("@/server/exercises/service").findExercises;
    logWorkout: typeof import("@/server/workouts/service").logWorkout;
    logSessionExercise: typeof import("@/server/workouts/service").logSessionExercise;
    reviseSessionSets: typeof import("@/server/workouts/service").reviseSessionSets;
    listAchievements: typeof import("@/server/gamification/service").listAchievements;
    getSkillXp: typeof import("@/server/gamification/service").getSkillXp;
  };
  let squat = "";
  let workoutId = "";
  const clientSessionId = "6f7c1a52-3b9e-4c55-9a51-2f3d1c0b7e11";

  const codes = async () => (await s.listAchievements(uid)).map((a) => a.code);
  const sets = async () =>
    db.execute<{ key: string; weight: number; reps: number }>(
      sql`select client_key as key, weight_kg::float as weight, reps from strength_sets where workout_id = ${workoutId} order by set_number`,
    );

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    uid = await createTestUser("corrections@example.com");
    await (await import("@/db/seed")).seed();
    date = (await import("@/server/clock")).today();
    const workouts = await import("@/server/workouts/service");
    const game = await import("@/server/gamification/service");
    s = {
      findExercises: (await import("@/server/exercises/service")).findExercises,
      logWorkout: workouts.logWorkout,
      logSessionExercise: workouts.logSessionExercise,
      reviseSessionSets: workouts.reviseSessionSets,
      listAchievements: game.listAchievements,
      getSkillXp: game.getSkillXp,
    };
    const [found] = await s.findExercises(uid, "Sentadilla");
    squat = found!.id;
    // A baseline two weeks ago (outside this week): 60 kg × 5.
    const before = addDays(date, -14);
    await onDate(before, () => s.logWorkout(uid, { performedOn: before, strength: [{ exerciseId: squat, sets: [{ weightKg: 60, reps: 5 }] }] }));
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("a typo saved as a record is corrected by key: the record and the mission it completed go back", async () => {
    const logged = await s.logSessionExercise(uid, {
      clientSessionId,
      performedOn: date,
      entryKeys: ["0:0", "0:1", "0:2"],
      strength: { exerciseId: squat, sets: [{ weightKg: 100, reps: 5 }, { weightKg: 60, reps: 5 }, { weightKg: 60, reps: 5 }] },
    });
    workoutId = logged.workoutId;
    expect(logged.unlocked.map((a) => a.code)).toEqual(
      expect.arrayContaining([`pr_weight:${squat}:100`, expect.stringMatching(/^mission:.*:set_pr$/)]),
    );
    const xpWithTypo = (await s.getSkillXp(uid)).legs;

    // 100 kg was meant to be 60 kg.
    const fixed = await s.reviseSessionSets(uid, { workoutId, edits: [{ key: "0:0", weightKg: 60, reps: 5, rpe: 8 }] });
    expect(fixed.workoutId).toBe(workoutId);
    expect(fixed.revoked.map((a) => a.code)).toEqual(
      expect.arrayContaining([`pr_weight:${squat}:100`, expect.stringMatching(/^mission:.*:set_pr$/)]),
    );
    const after = await codes();
    expect(after.some((c) => c.startsWith("pr_"))).toBe(false);
    expect(after.some((c) => c.endsWith(":set_pr"))).toBe(false);
    expect(after).toContain("workouts:1");
    expect((await s.getSkillXp(uid)).legs).toBeLessThan(xpWithTypo);
    expect((await sets()).map((r) => [r.key, r.weight])).toEqual([
      ["0:0", 60],
      ["0:1", 60],
      ["0:2", 60],
    ]);
  });

  it("an edit that makes a real record awards it", async () => {
    const fixed = await s.reviseSessionSets(uid, { workoutId, edits: [{ key: "0:2", weightKg: 65, reps: 5, rpe: null }] });
    expect(fixed.unlocked.map((a) => a.code)).toContain(`pr_weight:${squat}:65`);
    expect(await codes()).toContain(`pr_weight:${squat}:65`);
  });

  it("deletes by key are idempotent and take back what the set earned", async () => {
    const xpBefore = (await s.getSkillXp(uid)).legs;
    const deleted = await s.reviseSessionSets(uid, { workoutId, deletes: ["0:2"] });
    expect(deleted.revoked.map((a) => a.code)).toContain(`pr_weight:${squat}:65`);
    expect((await sets()).map((r) => r.key)).toEqual(["0:0", "0:1"]);
    expect((await s.getSkillXp(uid)).legs).toBeLessThan(xpBefore);

    // The retry of a lost response changes nothing.
    const again = await s.reviseSessionSets(uid, { workoutId, deletes: ["0:2"] });
    expect(again).toEqual({ workoutId, unlocked: [], revoked: [] });
    expect((await sets()).map((r) => r.key)).toEqual(["0:0", "0:1"]);

    // A later save of the session never brings the deleted key back by mistake.
    const appended = await s.logSessionExercise(uid, {
      workoutId,
      clientSessionId,
      entryKeys: ["0:3"],
      strength: { exerciseId: squat, sets: [{ weightKg: 60, reps: 6 }] },
    });
    expect(appended.alreadySaved).toBe(false);
    expect((await sets()).map((r) => r.key)).toEqual(["0:0", "0:1", "0:3"]);
  });

  it("corrections follow the same plausibility rules as a log", async () => {
    await expect(
      s.reviseSessionSets(uid, { workoutId, edits: [{ key: "0:0", weightKg: 400, reps: 5, rpe: null }] }),
    ).rejects.toThrow(/2,5 veces/);
    expect((await sets()).map((r) => r.weight)).toEqual([60, 60, 60]);
  });

  it("deleting every set removes the workout and its achievements", async () => {
    const result = await s.reviseSessionSets(uid, { workoutId, deletes: ["0:0", "0:1", "0:3"] });
    expect(result.workoutId).toBeNull();
    const [row] = await db.execute<{ n: number; a: number }>(
      sql`select (select count(*) from workouts where id = ${workoutId})::int as n, (select count(*) from achievements where workout_id = ${workoutId})::int as a`,
    );
    expect(row).toEqual({ n: 0, a: 0 });
    // The baseline workout keeps its own achievements.
    expect(await codes()).toContain("workouts:1");

    // The same session can save again: it starts a new workout under its client id.
    const restarted = await s.logSessionExercise(uid, {
      clientSessionId,
      performedOn: date,
      entryKeys: ["0:4"],
      strength: { exerciseId: squat, sets: [{ weightKg: 60, reps: 5 }] },
    });
    expect(restarted.workoutId).not.toBe(workoutId);
    await expect(s.reviseSessionSets(uid, { workoutId, deletes: ["0:0"] })).rejects.toThrow(/ya no existe/);
  });
});
