/**
 * Long-term members against a real Postgres (runs only with TEST_DATABASE_URL): the real
 * services driven day by day with a simulated clock (onDate), over 6-18 months and across
 * the 2026 → 2027 year boundary (2026 is an ISO year with 53 weeks: 2026-W53 runs from
 * Monday 2026-12-28 to Sunday 2027-01-03).
 *
 * Personas:
 * 1. "Perfect": every scheduled day for 60 weeks (plus a 2-year veteran built with bulk inserts).
 * 2. Heavy lifter: maxes the daily strength XP cap every day for a year (plus a load ceiling probe).
 * 3. Inconsistent: misses, moved sessions, backdating, routine switches, edits and undo.
 * 4. Returning: 4 months inactive, then back.
 *
 * Assertions marked "REGRESSION" guard long-term bugs this simulation found (and that are now
 * fixed); the comment names the code that used to be wrong. They use expect.soft so the rest of
 * the persona still runs if one regresses.
 *
 * Plumbing note: the simulated clock only fakes JS `Date`. Database defaults (`now()`) stay
 * real, so routines get their `created_at` moved to the simulated day right after creation
 * (in production both clocks agree).
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, onDate, truncateTables } from "./helpers";
import { addDays, isoDayOfWeek, isoWeekKey, isoWeekRange } from "@/domain/dates";
import { MAX_SET_WEIGHT_KG } from "@/domain/logRules";
import { cardioXp, levelForXp, strengthSetXp, xpForLevel } from "@/domain/xp";

const TEST_URL = process.env.TEST_DATABASE_URL;
const LONG = 900_000;

type Sets = { weightKg: number; reps: number }[];
type StrengthIn = { exerciseId: string; sets: Sets };
type CardioIn = { exerciseId: string; durationMin: number; speedKmh: number; inclinePct: number };

describe.skipIf(!TEST_URL)("long-term members (service layer, real database, simulated clock)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let m: {
    exercises: typeof import("@/server/exercises/service");
    routines: typeof import("@/server/routines/service");
    workouts: typeof import("@/server/workouts/service");
    game: typeof import("@/server/gamification/service");
    training: typeof import("@/server/training/service");
    athlete: typeof import("@/server/athlete/service");
    athleteRepo: typeof import("@/server/athlete/repository");
    ranking: typeof import("@/server/together/ranking");
    progression: typeof import("@/server/progression/service");
    clock: typeof import("@/server/clock");
  };
  const ex: Record<"bench" | "row" | "press" | "squat" | "legPress" | "walk", string> = {
    bench: "",
    row: "",
    press: "",
    squat: "",
    legPress: "",
    walk: "",
  };

  // ---------------------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------------------

  const sets = (weightKg: number, reps: number, n: number): Sets => Array.from({ length: n }, () => ({ weightKg, reps }));
  const noonIso = (date: string) => new Date(`${date}T12:00:00`).toISOString();

  /** Strength + cardio XP of a log, computed independently of the service. */
  const xpOf = (strength: StrengthIn[], cardio: CardioIn[] = []) =>
    strength.reduce((n, e) => n + e.sets.reduce((k, s) => k + strengthSetXp(s.weightKg, s.reps), 0), 0) +
    cardio.reduce((n, c) => n + cardioXp(c.durationMin, c.inclinePct, c.speedKmh), 0);

  const logOn = (uid: string, date: string, strength: StrengthIn[], cardio: CardioIn[] = []) =>
    onDate(date, () => m.workouts.logWorkout(uid, { performedOn: date, strength, cardio }));

  const streakOn = (uid: string, date: string) => onDate(date, () => m.game.getTrainingStreak(uid, date));

  const codes = async (uid: string) => (await m.game.listAchievements(uid)).map((a) => a.code);

  type DayPlan = { dayOfWeek: number; exerciseIds: string[] };
  const routineDays = (plan: DayPlan[]) =>
    plan.map((d) => ({
      dayOfWeek: d.dayOfWeek,
      title: `Día ${d.dayOfWeek}`,
      exercises: d.exerciseIds.map((exerciseId) => ({ exerciseId, sets: 3, repMin: 6, repMax: 10 })),
    }));

  /** Creates (and activates) a routine "on" `date`: created_at is moved to that day's noon. */
  async function createRoutineOn(uid: string, date: string, name: string, plan: DayPlan[], activate = true): Promise<string> {
    const view = await onDate(date, () => m.routines.createRoutine(uid, { name, activate, days: routineDays(plan) }));
    await db.execute(sql`update routines set created_at = ${noonIso(date)}::timestamptz where id = ${view.id}`);
    return view.id;
  }

  async function setDaysPerWeek(uid: string, n: number): Promise<void> {
    await m.athleteRepo.ensureProfileRow(db, uid);
    await db.execute(sql`update athlete_profile set days_per_week = ${n} where user_id = ${uid}`);
  }

  /** Player level invariants: integer level, 0 ≤ ratio < 1, xp within [50·n², 50·(n+1)²). */
  function levelViolations(p: { xp: number; level: number; current: number; needed: number; ratio: number }, label: string): string[] {
    const out: string[] = [];
    const nums = [p.xp, p.level, p.current, p.needed, p.ratio];
    if (nums.some((n) => !Number.isFinite(n))) out.push(`${label}: non-finite level field ${JSON.stringify(p)}`);
    if (!Number.isInteger(p.level) || p.level < 0) out.push(`${label}: bad level ${p.level}`);
    if (!(p.ratio >= 0 && p.ratio < 1)) out.push(`${label}: ratio out of [0,1): ${p.ratio}`);
    if (p.current < 0 || p.needed <= 0) out.push(`${label}: current/needed ${p.current}/${p.needed}`);
    if (!(xpForLevel(p.level) <= p.xp && p.xp < xpForLevel(p.level + 1))) out.push(`${label}: xp ${p.xp} not inside level ${p.level}`);
    if (p.level !== levelForXp(p.xp)) out.push(`${label}: level ${p.level} != levelForXp(${p.xp})`);
    return out;
  }

  /** Mission XP earned for the ISO week of `date`: weekly codes plus the daily routine_today codes. */
  async function missionXpOfWeek(uid: string, date: string): Promise<number> {
    const { start, end } = isoWeekRange(date);
    const [row] = await db.execute<{ xp: number }>(sql`
      select coalesce(sum(xp), 0)::int as xp from achievements
      where user_id = ${uid}
        and (code like ${`mission:${isoWeekKey(date)}:%`}
             or (code like 'mission:____-__-__:routine_today' and substr(code, 9, 10) between ${start} and ${end}))
    `);
    return row?.xp ?? 0;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    await (await import("@/db/seed")).seed();
    m = {
      exercises: await import("@/server/exercises/service"),
      routines: await import("@/server/routines/service"),
      workouts: await import("@/server/workouts/service"),
      game: await import("@/server/gamification/service"),
      training: await import("@/server/training/service"),
      athlete: await import("@/server/athlete/service"),
      athleteRepo: await import("@/server/athlete/repository"),
      ranking: await import("@/server/together/ranking"),
      progression: await import("@/server/progression/service"),
      clock: await import("@/server/clock"),
    };
    const lookup = await createTestUser("lookup@example.test");
    const names: Record<keyof typeof ex, string> = {
      bench: "Press de banca",
      row: "Remo con barra",
      press: "Press militar",
      squat: "Sentadilla",
      legPress: "Prensa",
      walk: "Caminata en cinta",
    };
    for (const [key, name] of Object.entries(names) as [keyof typeof ex, string][]) {
      const found = (await m.exercises.findExercises(lookup, name)).find((e) => e.name === name);
      if (!found) throw new Error(`seed exercise missing: ${name}`);
      ex[key] = found.id;
    }
  }, LONG);

  afterAll(async () => {
    await closeDb?.();
  });

  // ---------------------------------------------------------------------------------------
  // 1. The perfect member
  // ---------------------------------------------------------------------------------------

  it(
    "perfect member: 60 weeks on every scheduled day (2026-01-05 → 2027-02-28)",
    async () => {
      const uid = await createTestUser("perfect@example.test");
      const start = "2026-01-05"; // Monday
      const end = "2027-02-28"; // Sunday, 60 weeks later
      await setDaysPerWeek(uid, 4);
      // Mon: bench+row · Wed: squat+press+walk · Fri: bench+row · Sat: squat+walk
      const plan: DayPlan[] = [
        { dayOfWeek: 1, exerciseIds: [ex.bench, ex.row] },
        { dayOfWeek: 3, exerciseIds: [ex.squat, ex.press, ex.walk] },
        { dayOfWeek: 5, exerciseIds: [ex.bench, ex.row] },
        { dayOfWeek: 6, exerciseIds: [ex.squat, ex.walk] },
      ];
      await createRoutineOn(uid, start, "Rutina perfecta", plan);
      const scheduled = new Set(plan.map((d) => d.dayOfWeek));

      const violations: string[] = [];
      const streakAwards = new Map<string, number>();
      let expectedSkillXp = 0;
      let trainings = 0;
      let maxWeeklyMissionXp = 0;
      let maxDailyStrengthXp = 0;

      for (let date = start; date <= end; date = addDays(date, 1)) {
        const dow = isoDayOfWeek(date);
        const week = Math.floor(trainings / 4);

        if (dow === 1) {
          // Missions reset every Monday: nothing carried over from last week.
          const fresh = await onDate(date, () => m.game.getWeeklyMissions(uid, date));
          if (fresh.weekKey !== isoWeekKey(date)) violations.push(`${date}: weekKey ${fresh.weekKey}`);
          const trainDays = fresh.missions.find((x) => x.id === "train_days");
          if (!trainDays || trainDays.progress !== 0 || trainDays.completed) {
            violations.push(`${date}: train_days not reset (${JSON.stringify(trainDays)})`);
          }
        }

        if (scheduled.has(dow)) {
          const w = (base: number) => base + 2.5 * Math.floor(week / 4); // +2.5 kg every 4 weeks
          const strength: StrengthIn[] = [];
          const cardio: CardioIn[] = [];
          if (dow === 1 || dow === 5) strength.push({ exerciseId: ex.bench, sets: sets(w(40), 8, 3) }, { exerciseId: ex.row, sets: sets(w(40), 8, 3) });
          if (dow === 3) strength.push({ exerciseId: ex.squat, sets: sets(w(50), 6, 3) }, { exerciseId: ex.press, sets: sets(w(25), 8, 3) });
          if (dow === 6) strength.push({ exerciseId: ex.squat, sets: sets(w(50), 6, 3) });
          if (dow === 3 || dow === 6) cardio.push({ exerciseId: ex.walk, durationMin: 25, speedKmh: 5, inclinePct: 2 });

          const result = await logOn(uid, date, strength, cardio);
          trainings += 1;
          const gained = xpOf(strength, cardio);
          expectedSkillXp += gained;
          maxDailyStrengthXp = Math.max(maxDailyStrengthXp, xpOf(strength));
          if (result.xpGained !== gained) violations.push(`${date}: xpGained ${result.xpGained} != ${gained}`);

          const streak = await streakOn(uid, date);
          if (streak !== trainings) violations.push(`${date}: streak ${streak}, expected ${trainings}`);
          for (const a of result.unlocked.filter((u) => u.code.startsWith("streak:"))) {
            streakAwards.set(a.code, (streakAwards.get(a.code) ?? 0) + 1);
            if (a.code !== `streak:${trainings}`) violations.push(`${date}: ${a.code} awarded at streak ${trainings}`);
          }
        }

        if (dow === 7) {
          const weekKey = isoWeekKey(date);
          const all = new Set(await codes(uid));
          if (!all.has(`mission:${weekKey}:train_days`)) violations.push(`${weekKey}: train_days mission missing`);
          if (!all.has(`mission:${weekKey}:cardio_sessions`)) violations.push(`${weekKey}: cardio mission missing`);
          if (!all.has(`week_3:${weekKey}`)) violations.push(`${weekKey}: week_3 missing`);
          const missionXp = await missionXpOfWeek(uid, date);
          maxWeeklyMissionXp = Math.max(maxWeeklyMissionXp, missionXp);
          // Domain ceiling: weekly missions once (60+30+30+30+30) + the daily routine one (40) per scheduled day.
          if (missionXp > 180 + 40 * scheduled.size) violations.push(`${weekKey}: mission XP ${missionXp}`);

          if (Math.floor(trainings / 4) % 4 === 0) {
            const [player, totals, skills, skillXp] = await Promise.all([
              m.game.getPlayerLevel(uid),
              m.game.getAchievementTotals(uid),
              m.game.getSkills(uid),
              m.game.getSkillXp(uid),
            ]);
            violations.push(...levelViolations(player, `player@${date}`));
            for (const s of skills) violations.push(...levelViolations(s, `${s.muscleGroup}@${date}`));
            const skillTotal = Object.values(skillXp).reduce((a, b) => a + b, 0);
            if (skillTotal !== expectedSkillXp) violations.push(`${date}: skill XP ${skillTotal} != ${expectedSkillXp}`);
            if (player.xp !== expectedSkillXp + totals.xp) violations.push(`${date}: player XP ${player.xp} != ${expectedSkillXp} + ${totals.xp}`);
          }
        }
      }

      expect(trainings).toBe(240);
      expect(violations).toEqual([]);
      // Each streak milestone exactly once, on the log that reached it.
      expect(Object.fromEntries(streakAwards)).toEqual({ "streak:3": 1, "streak:7": 1, "streak:14": 1, "streak:30": 1 });

      // Year boundary: 2026-W53 (Dec 28 → Jan 3) is one week; nothing is keyed to a bogus week.
      const all = await codes(uid);
      expect(all).toEqual(expect.arrayContaining(["week_3:2026-W53", "mission:2026-W53:train_days", "mission:2027-W01:train_days"]));
      expect(all.filter((c) => /W00|W54|2027-W53/.test(c))).toEqual([]);
      expect(all.filter((c) => c.startsWith("week_3:"))).toHaveLength(60);
      expect(all.filter((c) => /^mission:\d{4}-W\d\d:train_days$/.test(c))).toHaveLength(60);
      expect(all.filter((c) => c.endsWith(":routine_today"))).toHaveLength(240);
      console.info(`[perfect] max mission XP in one week: ${maxWeeklyMissionXp}; max strength XP in one day: ${maxDailyStrengthXp}`);

      // Read paths the member opens after 14 months (Monday after the last week).
      const monday = "2027-03-01";
      await onDate(monday, async () => {
        const summary = await m.athlete.getAthleteSummary(uid);
        expect(summary.streak).toBe(240); // today pending
        expect(summary.player.level).toBe(levelForXp(summary.player.xp));
        expect(summary.totalWorkouts).toBe(240);
        expect(summary.lastWorkoutDate).toBe("2027-02-27");
        const today = await m.routines.getTodayPlan(uid, monday);
        expect(today?.items.map((i) => i.exerciseId)).toEqual([ex.bench, ex.row]);
        const weekPlan = await m.routines.getWeekPlan(uid, monday);
        expect(weekPlan?.days).toHaveLength(7);
        const trainingPlan = await m.training.getTrainingPlan(uid, 1, monday);
        expect(trainingPlan?.streak).toBe(240);
        expect(trainingPlan?.items.every((i) => i.strength?.weightKg === null || (i.strength?.weightKg ?? 0) <= MAX_SET_WEIGHT_KG)).toBe(true);
        const log = await m.game.getAchievementLog(uid);
        expect(log.total).toBe(all.length);
        expect(log.hasMore).toBe(log.total > 100);
        const history = await m.workouts.getExerciseHistory(uid, ex.bench, 1000);
        expect(history.sessions).toHaveLength(100); // capped page; 120 bench sessions exist
      });

      // Weekly adherence ("Mi semana"): needs on-time logs, so stamp each log at noon of its day.
      const tz = m.clock.appTimeZoneName();
      await db.execute(sql`update strength_sets s set logged_at = ((w.performed_on + time '12:00') at time zone ${tz}) from workouts w where w.id = s.workout_id and w.user_id = ${uid}`);
      await db.execute(sql`update cardio_logs c set logged_at = ((w.performed_on + time '12:00') at time zone ${tz}) from workouts w where w.id = c.workout_id and w.user_id = ${uid}`);
      for (const weekOf of ["2026-01-05", "2026-12-28", "2027-01-04", "2027-02-22"]) {
        const progress = await onDate(addDays(weekOf, 7), () => m.ranking.getMyWeekProgress(uid, weekOf));
        expect(progress, weekOf).toMatchObject({ planned: 4, done: 4 });
      }
    },
    LONG,
  );

  it(
    "veteran: the streak keeps growing past ~2 years of daily training",
    async () => {
      const uid = await createTestUser("veteran@example.test");
      const today = "2026-12-13";
      const start = addDays(today, -899); // 900 days of daily training up to today
      const every = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ dayOfWeek: d, exerciseIds: [ex.bench] }));
      await createRoutineOn(uid, start, "Todos los días", every);
      // History older than the backdating window is bulk inserted (one workout a day).
      await db.execute(sql`
        insert into workouts (user_id, performed_on, title)
        select ${uid}, d::date, 'Entreno' from generate_series(${start}::date, ${today}::date, interval '1 day') d
      `);
      // Before the 800-day walk bound nothing is off.
      expect(await streakOn(uid, addDays(start, 699))).toBe(700);
      expect(await streakOn(uid, addDays(start, 799))).toBe(800);
      // REGRESSION (was: src/domain/streak.ts:33,74 MAX_DAYS): the streak freezes at 800 trainings instead of growing.
      expect.soft(await streakOn(uid, today), "streak after 900 consecutive days").toBe(900);
    },
    LONG,
  );

  // ---------------------------------------------------------------------------------------
  // 2. The heavy lifter
  // ---------------------------------------------------------------------------------------

  it(
    "heavy lifter: the 4000 XP/day strength cap maxed every day of 2026",
    async () => {
      const uid = await createTestUser("heavy@example.test");
      const start = "2026-01-01";
      const end = "2026-12-31";
      const lifts = [ex.bench, ex.row, ex.press, ex.squat]; // chest, back, shoulders, legs
      await createRoutineOn(
        uid,
        start,
        "Volumen",
        [1, 2, 3, 4, 5, 6, 7].map((d) => ({ dayOfWeek: d, exerciseIds: lifts })),
      );
      // 4 exercises × 10 sets × 100 kg × 10 reps = 40 sets × 100 XP = 4000 XP (the daily cap, exactly).
      const day: StrengthIn[] = lifts.map((exerciseId) => ({ exerciseId, sets: sets(100, 10, 10) }));
      expect(xpOf(day)).toBe(4000);

      const timings: number[] = [];
      const violations: string[] = [];
      let days = 0;
      for (let date = start; date <= end; date = addDays(date, 1)) {
        const t0 = performance.now();
        const result = await logOn(uid, date, day);
        timings.push(performance.now() - t0);
        days += 1;
        if (result.xpGained !== 4000) violations.push(`${date}: xpGained ${result.xpGained}`);
        if (days % 30 === 0) {
          // The cap still holds after months: one more set is refused, and so is a 13th set.
          await expect(logOn(uid, date, [{ exerciseId: ex.bench, sets: sets(10, 10, 1) }])).rejects.toThrow(/XP de fuerza/);
          await expect(logOn(uid, date, [{ exerciseId: ex.bench, sets: sets(0, 1, 3) }])).rejects.toThrow(/series/);
          const player = await m.game.getPlayerLevel(uid);
          violations.push(...levelViolations(player, `player@${date}`));
          const streak = await streakOn(uid, date);
          if (streak !== days) violations.push(`${date}: streak ${streak} != ${days}`);
        }
      }
      expect(violations).toEqual([]);

      const [player, skills, totals, all] = await Promise.all([
        m.game.getPlayerLevel(uid),
        m.game.getSkills(uid),
        m.game.getAchievementTotals(uid),
        codes(uid),
      ]);
      expect(levelViolations(player, "player")).toEqual([]);
      for (const s of skills) expect(levelViolations(s, s.muscleGroup)).toEqual([]);
      expect(player.xp).toBe(365 * 4000 + totals.xp);
      for (const muscle of ["chest", "back", "shoulders", "legs"]) {
        const skill = skills.find((s) => s.muscleGroup === muscle)!;
        expect(skill.xp).toBe(365 * 1000);
        // One level-up achievement per log at most, never above the reached level.
        const levels = all.filter((c) => c.startsWith(`skill_level:${muscle}:`)).map((c) => Number(c.split(":")[2]));
        expect(Math.max(...levels)).toBe(skill.level);
        expect(levels.every((l) => Number.isInteger(l) && l > 0)).toBe(true);
      }
      expect(await streakOn(uid, end)).toBe(365);
      const log = await m.game.getAchievementLog(uid);
      expect(log.total).toBe(totals.count);
      const avg = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
      console.info(
        `[heavy] after 365 days: player level ${player.level} (${player.xp} XP, ratio ${player.ratio.toFixed(3)}), ` +
          `skill levels ${skills.filter((s) => s.xp > 0).map((s) => `${s.muscleGroup}=${s.level}`).join(" ")}, ` +
          `${totals.count} achievements; logWorkout ms: first 10 avg ${avg(timings.slice(0, 10))}, last 10 avg ${avg(timings.slice(-10))}`,
      );
    },
    LONG,
  );

  it(
    "load ceiling: the progression engine never prescribes more than a log accepts",
    async () => {
      const uid = await createTestUser("ceiling@example.test");
      // Leg press (5 kg step, 10-15 reps, 3 sets): a baseline single, then 500 kg × 15 × 4.
      await logOn(uid, "2026-06-01", [{ exerciseId: ex.legPress, sets: sets(300, 1, 1) }]);
      await logOn(uid, "2026-06-03", [{ exerciseId: ex.legPress, sets: sets(MAX_SET_WEIGHT_KG, 15, 4) }]);
      const rec = await onDate("2026-06-05", () => m.progression.getRecommendation(uid, ex.legPress));
      expect(rec.type).toBe("strength");
      const weight = rec.type === "strength" ? rec.recommendation.weightKg : null;
      // REGRESSION (was: src/domain/progression.ts:145-154, rule 2 "increase" has no ceiling): it prescribes 505 kg,
      // which every log path rejects (MAX_SET_WEIGHT_KG = 500 in src/domain/logRules.ts:17).
      expect.soft(weight, "recommended leg press load").toBeLessThanOrEqual(MAX_SET_WEIGHT_KG);
      const following = logOn(uid, "2026-06-05", [{ exerciseId: ex.legPress, sets: sets(weight ?? 0, 10, 3) }]);
      await expect.soft(following, "logging the prescribed load").resolves.toMatchObject({ alreadySaved: false });
    },
    LONG,
  );

  // ---------------------------------------------------------------------------------------
  // 3. The inconsistent member
  // ---------------------------------------------------------------------------------------

  it(
    "inconsistent member: misses, moved sessions, backdating, switches, edits and undo (2026-09-07 → 2027-01-17)",
    async () => {
      const uid = await createTestUser("inconsistent@example.test");
      const mwf = (ids: [string, string, string]): DayPlan[] => [
        { dayOfWeek: 1, exerciseIds: [ids[0]] },
        { dayOfWeek: 3, exerciseIds: [ids[1]] },
        { dayOfWeek: 5, exerciseIds: [ids[2]] },
      ];
      const one = (exerciseId: string, weightKg = 40): StrengthIn[] => [{ exerciseId, sets: sets(weightKg, 8, 3) }];
      const streakAwards: string[] = [];
      const log = async (date: string, exerciseId: string, weightKg = 40) => {
        const r = await logOn(uid, date, one(exerciseId, weightKg));
        streakAwards.push(...r.unlocked.filter((u) => u.code.startsWith("streak:")).map((u) => u.code));
        return r;
      };
      const playerXp = async () => (await m.game.getPlayerLevel(uid)).xp;

      // Routine A: Mon bench, Wed squat, Fri row (created Monday 2026-09-07).
      await createRoutineOn(uid, "2026-09-07", "Rutina A", mwf([ex.bench, ex.squat, ex.row]));

      // W1 (W37): all three.
      await log("2026-09-07", ex.bench);
      await log("2026-09-09", ex.squat);
      expect((await log("2026-09-11", ex.row)).unlocked.map((u) => u.code)).toContain("streak:3");
      expect(await streakOn(uid, "2026-09-11")).toBe(3);

      // W2: Mon, Wed; Friday missed but trained Saturday (moved session, same ISO week).
      await log("2026-09-14", ex.bench);
      await log("2026-09-16", ex.squat);
      expect(await streakOn(uid, "2026-09-18")).toBe(5); // Friday itself still pending
      await log("2026-09-19", ex.row);
      expect(await streakOn(uid, "2026-09-19")).toBe(6);
      expect(await streakOn(uid, "2026-09-20")).toBe(6);

      // W3: Mon (7: "Racha de 7"), Wednesday missed, Fri → 1; Sunday backdates Wednesday → 9.
      expect((await log("2026-09-21", ex.bench)).unlocked.map((u) => u.code)).toContain("streak:7");
      await log("2026-09-25", ex.row);
      expect(await streakOn(uid, "2026-09-25")).toBe(1);
      const wednesday = await onDate("2026-09-27", () => m.workouts.logWorkout(uid, { performedOn: "2026-09-23", strength: one(ex.squat) }));
      streakAwards.push(...wednesday.unlocked.filter((u) => u.code.startsWith("streak:")).map((u) => u.code));
      expect(await streakOn(uid, "2026-09-27")).toBe(9);
      // Backdating 8 days is refused.
      await expect(onDate("2026-09-27", () => m.workouts.logWorkout(uid, { performedOn: "2026-09-19", strength: one(ex.row) }))).rejects.toThrow(/7 días/);

      // W4: vacation. W5 Monday: before logging the streak is 0 (Friday 10-02 missed), then 1.
      expect(await streakOn(uid, "2026-10-05")).toBe(0);
      await log("2026-10-05", ex.bench);
      expect(await streakOn(uid, "2026-10-05")).toBe(1);

      // W5 Tuesday: switch to routine B (Tue/Thu/Sat); the streak keeps Monday under A.
      await createRoutineOn(uid, "2026-10-06", "Rutina B", [
        { dayOfWeek: 2, exerciseIds: [ex.press] },
        { dayOfWeek: 4, exerciseIds: [ex.squat] },
        { dayOfWeek: 6, exerciseIds: [ex.row] },
      ]);
      await log("2026-10-06", ex.press);
      expect(await streakOn(uid, "2026-10-06")).toBe(2);
      await log("2026-10-08", ex.squat);
      await log("2026-10-10", ex.row);
      expect(await streakOn(uid, "2026-10-10")).toBe(4);

      // W6 Monday: switch again, to a new routine C (Mon/Wed/Fri).
      await createRoutineOn(uid, "2026-10-12", "Rutina C", mwf([ex.bench, ex.squat, ex.row]));
      await log("2026-10-12", ex.bench);
      expect(await streakOn(uid, "2026-10-12")).toBe(5);
      await log("2026-10-14", ex.squat);
      await log("2026-10-16", ex.row);
      expect(await streakOn(uid, "2026-10-16")).toBe(7);

      // W7 Monday: guided session, a set edited up (a record) and back, then undone and re-logged.
      const xpBefore = await playerXp();
      const session = await onDate("2026-10-19", () =>
        m.workouts.logSessionExercise(uid, {
          clientSessionId: randomUUID(),
          performedOn: "2026-10-19",
          entryKeys: ["0:0", "0:1", "0:2"],
          strength: { exerciseId: ex.bench, sets: sets(40, 8, 3) },
        }),
      );
      const xpAfterSession = await playerXp();
      const up = await onDate("2026-10-19", () =>
        m.workouts.reviseSessionSets(uid, { workoutId: session.workoutId, edits: [{ key: "0:2", weightKg: 42.5, reps: 8, rpe: null }] }),
      );
      expect(up.unlocked.map((u) => u.code)).toEqual(expect.arrayContaining([`pr_weight:${ex.bench}:42.5`, "mission:2026-W43:set_pr"]));
      const down = await onDate("2026-10-19", () =>
        m.workouts.reviseSessionSets(uid, { workoutId: session.workoutId, edits: [{ key: "0:2", weightKg: 40, reps: 8, rpe: null }] }),
      );
      expect(down.revoked.map((r) => r.code)).toEqual(expect.arrayContaining([`pr_weight:${ex.bench}:42.5`, "mission:2026-W43:set_pr"]));
      expect(await playerXp()).toBe(xpAfterSession); // edit up and back: no XP left behind
      const undone = await onDate("2026-10-19", () => m.workouts.deleteLastWorkout(uid));
      expect(undone?.workoutId).toBe(session.workoutId);
      expect(await playerXp()).toBe(xpBefore);
      expect(await streakOn(uid, "2026-10-19")).toBe(7); // Monday pending again
      await log("2026-10-19", ex.bench);
      expect(await playerXp()).toBe(xpAfterSession); // same log again: same XP, nothing doubled
      await log("2026-10-21", ex.squat);
      await log("2026-10-23", ex.row);
      expect(await streakOn(uid, "2026-10-23")).toBe(10);

      // W8 (2026-W44): Mon, Wed; Friday missed. Monday 11-02 backdates Saturday 10-31 (moved session).
      await log("2026-10-26", ex.bench);
      await log("2026-10-28", ex.squat);
      await onDate("2026-11-02", () => m.workouts.logWorkout(uid, { performedOn: "2026-10-31", strength: one(ex.row) }));
      expect(await streakOn(uid, "2026-11-02")).toBe(13); // Monday pending; Saturday covers Friday
      const w44 = await codes(uid);
      expect(w44).toContain("week_3:2026-W44"); // the backdated day completes that week's 3 days...
      // REGRESSION (was: src/server/workouts/service.ts:276 missions use today's week, not the workout's):
      // ...but "Entrena 3 días" of that same week is never awarded.
      expect.soft(w44, "train_days mission of the backdated week").toContain("mission:2026-W44:train_days");
      expect((await log("2026-11-02", ex.bench)).unlocked.map((u) => u.code)).toContain("streak:14");
      expect(await streakOn(uid, "2026-11-02")).toBe(14);

      // W9 (2026-W45): Wed, Fri; Sunday guided session with a typo (90 kg) that is a record.
      await log("2026-11-04", ex.squat);
      await log("2026-11-06", ex.row);
      const typo = await onDate("2026-11-08", () =>
        m.workouts.logSessionExercise(uid, {
          clientSessionId: randomUUID(),
          performedOn: "2026-11-08",
          entryKeys: ["0:0", "0:1", "0:2"],
          strength: { exerciseId: ex.bench, sets: [{ weightKg: 90, reps: 8 }, ...sets(40, 8, 2)] },
        }),
      );
      expect(typo.unlocked.map((u) => u.code)).toEqual(expect.arrayContaining([`pr_weight:${ex.bench}:90`, "mission:2026-W45:set_pr"]));
      // Monday (next ISO week, inside the 7-day window) the typo is corrected.
      const fixed = await onDate("2026-11-09", () =>
        m.workouts.reviseSessionSets(uid, { workoutId: typo.workoutId, edits: [{ key: "0:0", weightKg: 40, reps: 8, rpe: null }] }),
      );
      expect(fixed.revoked.map((r) => r.code)).toContain(`pr_weight:${ex.bench}:90`);
      // REGRESSION (was: src/server/workouts/service.ts:623-626 re-judges the missions of today's week only):
      // last week's "Bate 1 récord" stays although the only record of that week is gone.
      expect.soft(await codes(uid), "stale set_pr mission after the typo fix").not.toContain("mission:2026-W45:set_pr");
      // Wed 15, Fri 16; the Sunday session is an extra (unscheduled) day; Monday 11-09 is pending.
      expect(await streakOn(uid, "2026-11-09")).toBe(16);

      // W10 → 2027-W02: every scheduled day, except New Year's Day (Fri 2027-01-01) moved to Saturday.
      let expected = 16;
      const mwfIds: Record<number, string> = { 1: ex.bench, 3: ex.squat, 5: ex.row };
      const violations: string[] = [];
      for (let date = "2026-11-09"; date <= "2027-01-17"; date = addDays(date, 1)) {
        const dow = isoDayOfWeek(date);
        if (date === "2027-01-01") continue;
        const moved = date === "2027-01-02";
        if (!mwfIds[dow] && !moved) continue;
        await log(date, mwfIds[dow] ?? ex.row);
        expected += 1;
        const streak = await streakOn(uid, date);
        if (streak !== expected) violations.push(`${date}: streak ${streak}, expected ${expected}`);
      }
      expect(violations).toEqual([]);
      expect(expected).toBe(46); // 16 + 10 weeks × 3

      // Milestones: each streak achievement awarded once over the whole period, never lost.
      expect(streakAwards.sort()).toEqual(["streak:14", "streak:3", "streak:30", "streak:7"]);
      expect((await codes(uid)).filter((c) => c.startsWith("streak:")).sort()).toEqual(["streak:14", "streak:3", "streak:30", "streak:7"]);
      const all = await codes(uid);
      expect(all).toEqual(expect.arrayContaining(["week_3:2026-W53", "mission:2026-W53:train_days"]));
      expect(levelViolations(await m.game.getPlayerLevel(uid), "player")).toEqual([]);
    },
    LONG,
  );

  it(
    "switching back to a saved routine keeps the streak earned before the first switch",
    async () => {
      const uid = await createTestUser("switchback@example.test");
      const a = await createRoutineOn(uid, "2026-03-02", "Rutina A", [
        { dayOfWeek: 1, exerciseIds: [ex.bench] },
        { dayOfWeek: 3, exerciseIds: [ex.squat] },
        { dayOfWeek: 5, exerciseIds: [ex.row] },
      ]);
      for (const [date, id] of [
        ["2026-03-02", ex.bench],
        ["2026-03-04", ex.squat],
        ["2026-03-06", ex.row],
        ["2026-03-09", ex.bench],
      ] as const) {
        await logOn(uid, date, [{ exerciseId: id, sets: sets(40, 8, 3) }]);
      }
      expect(await streakOn(uid, "2026-03-09")).toBe(4);
      // Tuesday: routine B (Tue/Thu/Sat), all three done.
      await createRoutineOn(uid, "2026-03-10", "Rutina B", [
        { dayOfWeek: 2, exerciseIds: [ex.press] },
        { dayOfWeek: 4, exerciseIds: [ex.squat] },
        { dayOfWeek: 6, exerciseIds: [ex.row] },
      ]);
      for (const date of ["2026-03-10", "2026-03-12", "2026-03-14"]) {
        await logOn(uid, date, [{ exerciseId: ex.press, sets: sets(30, 8, 3) }]);
      }
      expect(await streakOn(uid, "2026-03-14")).toBe(7);
      // Monday: back to the saved routine A, trained the same day.
      await onDate("2026-03-16", () => m.routines.activateSavedRoutine(uid, a, "2026-03-16"));
      await logOn(uid, "2026-03-16", [{ exerciseId: ex.bench, sets: sets(40, 8, 3) }]);
      // REGRESSION (was: src/server/routines/service.ts:567 overwrites activated_at, so the routine's first
      // active period 03-02 → 03-10 is forgotten; getPastRoutinePeriods only knows one period per
      // row and the walk stops at 03-10): 4 instead of 8.
      expect.soft(await streakOn(uid, "2026-03-16"), "streak after switching back to routine A").toBe(8);
    },
    LONG,
  );

  // ---------------------------------------------------------------------------------------
  // 4. The returning member
  // ---------------------------------------------------------------------------------------

  it(
    "returning member: 8 weeks, 4 months away, then back (2026-01-05 → 2026-07-10)",
    async () => {
      const uid = await createTestUser("returning@example.test");
      await createRoutineOn(uid, "2026-01-05", "Rutina", [
        { dayOfWeek: 1, exerciseIds: [ex.bench] },
        { dayOfWeek: 3, exerciseIds: [ex.squat] },
        { dayOfWeek: 5, exerciseIds: [ex.row] },
      ]);
      const ids: Record<number, string> = { 1: ex.bench, 3: ex.squat, 5: ex.row };
      let n = 0;
      for (let date = "2026-01-05"; date <= "2026-02-27"; date = addDays(date, 1)) {
        const id = ids[isoDayOfWeek(date)];
        if (!id) continue;
        await logOn(uid, date, [{ exerciseId: id, sets: sets(40 + 2.5 * Math.floor(n / 6), 8, 3) }]);
        n += 1;
      }
      expect(n).toBe(24);
      expect(await streakOn(uid, "2026-03-01")).toBe(24);
      expect(await streakOn(uid, "2026-03-02")).toBe(24); // Monday pending
      expect(await streakOn(uid, "2026-03-04")).toBe(0); // Monday missed
      const xpAtBreak = (await m.game.getPlayerLevel(uid)).xp;

      // During the break: every Monday the read paths still work and nothing decays.
      for (let date = "2026-03-09"; date <= "2026-06-29"; date = addDays(date, 7)) {
        await onDate(date, async () => {
          const missions = await m.game.getWeeklyMissions(uid, date);
          expect(missions.missions.find((x) => x.id === "train_days")).toMatchObject({ progress: 0, completed: false });
          expect(await m.game.getTrainingStreak(uid, date)).toBe(0);
          expect((await m.routines.getTodayPlan(uid, date))?.items).toHaveLength(1);
        });
      }
      expect((await m.game.getPlayerLevel(uid)).xp).toBe(xpAtBreak);
      const summary = await onDate("2026-05-15", () => m.athlete.getAthleteSummary(uid));
      expect(summary.streak).toBe(0);
      expect(summary.lastWorkoutDate).toBe("2026-02-27");

      // Back on Monday 2026-07-06, before logging anything.
      const back = "2026-07-06";
      expect(await streakOn(uid, back)).toBe(0);
      const plan = await onDate(back, () => m.training.getTrainingPlan(uid, 1, back));
      expect(plan?.streak).toBe(0);
      const rec = await onDate(back, () => m.progression.getRecommendation(uid, ex.bench));
      console.info(`[returning] bench prescription after 4 months off: ${JSON.stringify(rec.type === "strength" ? rec.recommendation : rec)}`);

      // "Deshacer" on the exercise page / the coach's delete_last_log: the last log is 4 months old.
      const undo = await onDate(back, () => m.workouts.deleteLastWorkout(uid).catch((e: unknown) => e));
      // REGRESSION (was: src/server/workouts/service.ts:651-696 has no age limit, unlike reviseSessionSets'
      // 7-day window at :521): undo deletes the 2026-02-27 workout and the achievements it earned.
      const undonePerformedOn = undo && typeof undo === "object" && "performedOn" in undo ? undo.performedOn : null;
      expect.soft(undonePerformedOn, "undo of a 4-month-old workout").toBeNull();
      const xpAfterUndo = (await m.game.getPlayerLevel(uid)).xp;

      const returned = [];
      for (const [date, id] of [
        [back, ex.bench],
        ["2026-07-08", ex.squat],
        ["2026-07-10", ex.row],
      ] as const) {
        returned.push(await logOn(uid, date, [{ exerciseId: id, sets: sets(40, 8, 3) }]));
      }
      expect(await streakOn(uid, "2026-07-10")).toBe(3);
      // Old milestones are not paid twice; the week's mission is paid once.
      const unlocked = returned.flatMap((r) => r.unlocked.map((u) => u.code));
      expect(unlocked.filter((c) => c.startsWith("streak:"))).toEqual([]);
      expect(unlocked.filter((c) => c === "mission:2026-W28:train_days")).toHaveLength(1);
      const player = await m.game.getPlayerLevel(uid);
      expect(levelViolations(player, "player")).toEqual([]);
      expect(player.xp).toBeGreaterThan(xpAfterUndo);
    },
    LONG,
  );
});
