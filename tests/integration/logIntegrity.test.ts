/**
 * Training-log integrity against a real Postgres (runs only with TEST_DATABASE_URL):
 * - TR-04: retried saves (lost response, offline queue, double tap) never duplicate a
 *   workout, a set, XP or an achievement (client session id + entry keys, migration 0021).
 * - TR-05: a session saved late lands on its real date, within the 7-day window.
 * - GAM-1 / GAM-11: implausible sets and out-of-window or impossible dates are refused.
 * - GAM-2: weekly achievements and the cardio mission count training days, not log entries.
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays } from "@/domain/dates";
import { createTestUser, onDate, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_URL)("training-log integrity (service layer, real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let date = "";
  let uid = "";
  let workouts: typeof import("@/server/workouts/service");
  let gamification: typeof import("@/server/gamification/service");
  const ids: Record<string, string> = {};

  const count = async (table: string) => {
    const [row] = await db.execute<{ n: number }>(sql.raw(`select count(*)::int as n from ${table}`));
    return row?.n ?? 0;
  };
  const playerXp = async () => (await gamification.getPlayerLevel(uid)).xp;
  const squat = (sets: { weightKg: number; reps: number }[]) => ({ exerciseId: ids.squat!, sets });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    await (await import("@/db/seed")).seed();
    date = (await import("@/server/clock")).today();
    workouts = await import("@/server/workouts/service");
    gamification = await import("@/server/gamification/service");
    const { findExercises } = await import("@/server/exercises/service");
    const probe = await createTestUser("probe@example.com");
    for (const [key, name] of [
      ["squat", "Sentadilla"],
      ["plank", "Plancha"],
      ["walk", "Caminata en cinta"],
    ] as const) {
      const [found] = await findExercises(probe, name);
      ids[key] = found!.id;
    }
  });

  beforeEach(async () => {
    await truncateTables("achievements, strength_sets, cardio_logs, workouts, routines");
    uid = await createTestUser(`athlete-${randomUUID()}@example.com`);
  });

  afterAll(async () => {
    await closeDb?.();
  });

  describe("idempotent saves (TR-04)", () => {
    it("migration 0021 is additive and safe to run twice", async () => {
      const statements = readFileSync("./drizzle/0021_client_idempotency_keys.sql", "utf8")
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean);
      for (const statement of statements) await db.execute(sql.raw(statement));
      const [row] = await db.execute<{ n: number }>(sql`
        select count(*)::int as n from pg_indexes
        where indexname in ('workouts_user_client_session_idx', 'strength_sets_workout_client_key_idx', 'cardio_logs_workout_client_key_idx')
      `);
      expect(row?.n).toBe(3);
    });

    it("a retried first save (lost response) finds its workout and writes nothing twice", async () => {
      const clientSessionId = randomUUID();
      const input = {
        clientSessionId,
        performedOn: date,
        title: "Pierna",
        entryKeys: ["0:0", "0:1", "0:2"],
        strength: squat([8, 8, 8].map((reps) => ({ weightKg: 60, reps }))),
      };
      const first = await workouts.logSessionExercise(uid, input);
      const xp = await playerXp();
      const retry = await workouts.logSessionExercise(uid, input);

      expect(retry).toMatchObject({ workoutId: first.workoutId, alreadySaved: true, xpGained: 0, unlocked: [] });
      expect(first.alreadySaved).toBe(false);
      expect(await count("workouts")).toBe(1);
      expect(await count("strength_sets")).toBe(3);
      expect(await playerXp()).toBe(xp);
    });

    it("a retry that carries one more set saves only the new set", async () => {
      const clientSessionId = randomUUID();
      const base = { clientSessionId, performedOn: date };
      const first = await workouts.logSessionExercise(uid, {
        ...base,
        entryKeys: ["0:0", "0:1"],
        strength: squat([{ weightKg: 60, reps: 8 }, { weightKg: 60, reps: 8 }]),
      });
      // The response was lost, then the athlete did one more set: the client resends all three.
      const retry = await workouts.logSessionExercise(uid, {
        ...base,
        entryKeys: ["0:0", "0:1", "0:2"],
        strength: squat([{ weightKg: 60, reps: 8 }, { weightKg: 60, reps: 8 }, { weightKg: 60, reps: 7 }]),
      });
      expect(retry).toMatchObject({ workoutId: first.workoutId, alreadySaved: false });
      expect(retry.strength[0]!.sets).toEqual([{ weightKg: 60, reps: 7, rpe: null }]);
      const rows = await db.execute<{ set_number: number; client_key: string }>(
        sql`select set_number, client_key from strength_sets order by set_number`,
      );
      expect(rows.map((r) => [r.set_number, r.client_key])).toEqual([
        [1, "0:0"],
        [2, "0:1"],
        [3, "0:2"],
      ]);
    });

    it("parallel duplicates of the first save create one workout and one copy of each set", async () => {
      const input = {
        clientSessionId: randomUUID(),
        performedOn: date,
        entryKeys: ["0:0", "0:1"],
        strength: squat([{ weightKg: 50, reps: 10 }, { weightKg: 50, reps: 10 }]),
      };
      const results = await Promise.all(Array.from({ length: 5 }, () => workouts.logSessionExercise(uid, input)));
      expect(new Set(results.map((r) => r.workoutId)).size).toBe(1);
      expect(results.filter((r) => !r.alreadySaved)).toHaveLength(1);
      expect(await count("workouts")).toBe(1);
      expect(await count("strength_sets")).toBe(2);
      expect((await gamification.listAchievements(uid)).filter((a) => a.code === "workouts:1")).toHaveLength(1);
    });

    it("cardio entries are keyed too; appends to the same workout still work", async () => {
      const clientSessionId = randomUUID();
      const first = await workouts.logSessionExercise(uid, {
        clientSessionId,
        performedOn: date,
        entryKeys: ["0:0"],
        strength: squat([{ weightKg: 60, reps: 8 }]),
      });
      const cardio = {
        workoutId: first.workoutId,
        clientSessionId,
        performedOn: date,
        entryKeys: ["1:cardio"],
        cardio: { exerciseId: ids.walk!, durationMin: 15, speedKmh: 5, inclinePct: 1 },
      };
      await workouts.logSessionExercise(uid, cardio);
      expect(await workouts.logSessionExercise(uid, cardio)).toMatchObject({ alreadySaved: true });
      expect(await count("cardio_logs")).toBe(1);
    });

    it("a manual form submission retried with the same id is saved once", async () => {
      const clientId = randomUUID();
      const input = { strength: [squat([{ weightKg: 40, reps: 10 }])] };
      const first = await workouts.logWorkout(uid, input, { clientId });
      const retry = await workouts.logWorkout(uid, input, { clientId });
      expect(retry).toMatchObject({ workoutId: first.workoutId, alreadySaved: true, xpGained: 0 });
      // Without an id (the coach) every call is its own workout, as before.
      await workouts.logWorkout(uid, input);
      expect(await count("workouts")).toBe(2);
      await expect(workouts.logWorkout(uid, input, { clientId: "not-a-uuid" })).rejects.toThrow();
    });

    it("entry keys must match the sets and be unique", async () => {
      await expect(
        workouts.logSessionExercise(uid, { entryKeys: ["0:0"], strength: squat([{ weightKg: 60, reps: 8 }, { weightKg: 60, reps: 8 }]) }),
      ).rejects.toThrow(/clave/);
      await expect(
        workouts.logSessionExercise(uid, { entryKeys: ["0:0", "0:0"], strength: squat([{ weightKg: 60, reps: 8 }, { weightKg: 60, reps: 8 }]) }),
      ).rejects.toThrow(/repetirse/);
    });
  });

  describe("dates (TR-05, GAM-11)", () => {
    it("a session saved late lands on its real date; more than 7 days back is refused", async () => {
      const yesterday = addDays(date, -1);
      const late = await workouts.logSessionExercise(uid, {
        clientSessionId: randomUUID(),
        performedOn: yesterday,
        strength: squat([{ weightKg: 60, reps: 8 }]),
      });
      expect(late.performedOn).toBe(yesterday);
      // Appending to it later the same week still works.
      await workouts.logSessionExercise(uid, { workoutId: late.workoutId, performedOn: yesterday, strength: squat([{ weightKg: 60, reps: 8 }]) });

      await expect(
        workouts.logSessionExercise(uid, { performedOn: addDays(date, -8), strength: squat([{ weightKg: 60, reps: 8 }]) }),
      ).rejects.toThrow("Solo puedes registrar entrenamientos de los últimos 7 días.");
      await expect(workouts.logWorkout(uid, { performedOn: addDays(date, -8), strength: [squat([{ weightKg: 60, reps: 8 }])] })).rejects.toThrow(
        /últimos 7 días/,
      );
      await expect(workouts.logWorkout(uid, { performedOn: addDays(date, 1), strength: [squat([{ weightKg: 60, reps: 8 }])] })).rejects.toThrow(
        /futuro/,
      );
      await expect(workouts.logWorkout(uid, { performedOn: "2026-02-31", strength: [squat([{ weightKg: 60, reps: 8 }])] })).rejects.toThrow(
        /no existe/,
      );
      expect(await count("workouts")).toBe(1);
    });

    it("a workout older than 7 days can no longer be appended to", async () => {
      const old = await onDate(addDays(date, -10), () =>
        workouts.logSessionExercise(uid, { performedOn: addDays(date, -10), strength: squat([{ weightKg: 60, reps: 8 }]) }),
      );
      await expect(
        workouts.logSessionExercise(uid, { workoutId: old.workoutId, strength: squat([{ weightKg: 60, reps: 8 }]) }),
      ).rejects.toThrow(/más de 7 días/);
    });
  });

  describe("plausibility (GAM-1)", () => {
    it("refuses the 1000 kg × 300 set and absurd jumps; nothing is written", async () => {
      await expect(workouts.logWorkout(uid, { strength: [squat([{ weightKg: 1000, reps: 300 }])] })).rejects.toThrow();
      await expect(workouts.logWorkout(uid, { strength: [squat([{ weightKg: 0, reps: 150 }])] })).rejects.toThrow(/máximo por serie es 100/);
      await expect(workouts.logWorkout(uid, { strength: [squat([{ weightKg: 450, reps: 10 }])] })).rejects.toThrow(/no parece real/);

      await workouts.logWorkout(uid, { strength: [squat([{ weightKg: 60, reps: 8 }])] });
      await expect(workouts.logWorkout(uid, { strength: [squat([{ weightKg: 200, reps: 5 }])] })).rejects.toThrow(
        /más de 2,5 veces tu mejor marca \(60 kg\)/,
      );
      await expect(workouts.logSessionExercise(uid, { strength: squat([{ weightKg: 60, reps: 100 }]) })).rejects.toThrow(
        /supera por mucho/,
      );
      // A real step up is fine and is a record (the 60 kg log was the baseline).
      const better = await workouts.logWorkout(uid, { strength: [squat([{ weightKg: 70, reps: 6 }])] });
      expect(better.unlocked.map((a) => a.code)).toContain(`pr_weight:${ids.squat}:70`);
      expect(await count("workouts")).toBe(2);
    });

    it("caps sets per exercise and strength XP per day, across logs (GAM-1 farming)", async () => {
      const set = { weightKg: 60, reps: 8 };
      await workouts.logWorkout(uid, { strength: [squat(Array(10).fill(set))] });
      await expect(workouts.logSessionExercise(uid, { strength: squat(Array(3).fill(set)) })).rejects.toThrow(
        /más de 12 series de Sentadilla/,
      );
      expect(await count("strength_sets")).toBe(10);

      // A first log of near-max sets can no longer earn ~17,400 XP: the day stops at 4000.
      const other = await createTestUser(`farmer-${randomUUID()}@example.com`);
      const heavy = { weightKg: 290, reps: 20 };
      await expect(workouts.logWorkout(other, { strength: [squat(Array(12).fill(heavy))] })).rejects.toThrow(
        /máximo de XP de fuerza por día/,
      );
      await workouts.logWorkout(other, { strength: [squat(Array(6).fill(heavy))] }); // 3480 XP
      await expect(workouts.logWorkout(other, { strength: [squat([heavy])] })).rejects.toThrow(/máximo de XP de fuerza/);
      const skillXp = Object.values(await gamification.getSkillXp(other)).reduce((a, b) => a + b, 0);
      expect(skillXp).toBe(3480);
    });

    it("timed holds log seconds (up to 600) without the rep cap", async () => {
      const hold = await workouts.logWorkout(uid, { strength: [{ exerciseId: ids.plank!, sets: [{ weightKg: 0, reps: 180 }] }] });
      expect(hold.xpGained).toBe(180);
    });

    it("cardio under 3 minutes is saved but earns no XP, records or mission progress", async () => {
      const short = await workouts.logWorkout(uid, { cardio: [{ exerciseId: ids.walk!, durationMin: 2, speedKmh: 6, inclinePct: 0 }] });
      expect(short.xpGained).toBe(0);
      const missions = await gamification.getWeeklyMissions(uid);
      expect(missions.missions.find((m) => m.id === "cardio_sessions")?.progress).toBe(0);
    });
  });

  describe("weekly counts use training days (GAM-2)", () => {
    it("four logs on one day are one day; three different days make 'Semana de hierro'", async () => {
      const monday = "2026-11-02";
      const log = (day: string, weightKg: number) =>
        onDate(day, () => workouts.logWorkout(uid, { performedOn: day, strength: [squat([{ weightKg, reps: 8 }])] }));
      for (let i = 0; i < 4; i++) {
        const result = await log(monday, 40);
        expect(result.unlocked.some((a) => a.code.startsWith("week_3:"))).toBe(false);
      }
      expect((await log(addDays(monday, 1), 40)).unlocked.some((a) => a.code.startsWith("week_3:"))).toBe(false);
      expect((await log(addDays(monday, 2), 40)).unlocked.map((a) => a.code)).toContain("week_3:2026-W45");
      // Training-day milestones too: 6 logs over 3 days is not "10 entrenamientos" territory.
      const codes = (await gamification.listAchievements(uid)).map((a) => a.code);
      expect(codes.filter((c) => c.startsWith("workouts:"))).toEqual(["workouts:1"]);
    });

    it("the cardio mission counts days with a real session", async () => {
      const day = "2026-11-03";
      const cardio = (durationMin: number) =>
        onDate(day, () => workouts.logWorkout(uid, { performedOn: day, cardio: [{ exerciseId: ids.walk!, durationMin, speedKmh: 5, inclinePct: 0 }] }));
      await cardio(10);
      await cardio(12);
      const missions = await onDate(day, () => gamification.getWeeklyMissions(uid, day));
      expect(missions.missions.find((m) => m.id === "cardio_sessions")).toMatchObject({ progress: 1, completed: false });
    });
  });
});
