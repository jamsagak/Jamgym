/**
 * Read queries over workouts, sets and cardio logs. Every function takes the
 * executor (so it can run inside a transaction) and the user whose data it reads:
 * sets and cardio logs are scoped through their workout (`workouts.user_id`).
 */
import { and, asc, between, count, countDistinct, desc, eq, gte, inArray, lte, ne, sql, type SQL } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { cardioLogs, exercises, strengthSets, workouts } from "@/db/schema";
import type { PreviousBests } from "@/domain/achievements";
import { cardioTypeOf } from "@/domain/cardio";
import { MAX_CARDIO_XP_MINUTES, MIN_CARDIO_MINUTES } from "@/domain/logRules";
import { epley1RM } from "@/domain/oneRepMax";
import { CYCLE_WEEKS, DELOAD_WEEK_INDEX } from "@/domain/periodization";
import type { CardioSession, StrengthSession } from "@/domain/progression";
import { cardioXp, emptySkillXp, strengthSetXp, type SkillXp, type XpCardioEntry, type XpStrengthEntry } from "@/domain/xp";
import { appTimeZoneName } from "../clock";
import { memoizePoolRead } from "../requestMemo";

export interface StrengthSessionDetail extends StrengthSession {
  workoutId: string;
  sets: { setNumber: number; weightKg: number; reps: number; rpe: number | null }[];
}

export interface CardioSessionDetail extends CardioSession {
  workoutId: string;
  performedOn: string;
  distanceKm: number | null;
  avgHeartRate: number | null;
  source: "app" | "google_health";
}

export interface SessionQueryOptions {
  /**
   * Anchor (Monday) of the active mesocycle: sessions done during its planned deload
   * weeks are skipped, so the lighter deload work is never read as a stall/regression.
   * Mirrors `isDeloadDate` in domain/periodization.ts.
   */
  skipDeloadWeeksOf?: string | null;
  /**
   * Also skip sessions marked as deload when they were logged (`workouts.deload`): deloads of a
   * routine the athlete has since replaced, whose cycle the active anchor no longer describes.
   */
  skipDeloadSessions?: boolean;
}

function outsideDeloadWeeks({ skipDeloadWeeksOf: anchor, skipDeloadSessions }: SessionQueryOptions): SQL | undefined {
  const marked = skipDeloadSessions ? sql`not ${workouts.deload}` : undefined;
  if (!anchor) return marked;
  const days = sql`(${workouts.performedOn} - ${anchor}::date)`;
  return and(
    marked,
    sql`not (${days} >= 0 and (${days} / 7) % ${sql.raw(String(CYCLE_WEEKS))} = ${sql.raw(String(DELOAD_WEEK_INDEX))})`,
  );
}

/**
 * Strength sessions for one exercise, newest first, limited by number of sessions.
 * A session is a calendar day: several logs of the same exercise on the same date
 * (e.g. reported set by set through the coach) are merged, so the progression
 * engine never mistakes them for separate sessions.
 */
export async function getStrengthSessions(
  db: DbExecutor,
  userId: string,
  exerciseId: string,
  limit: number,
  options: SessionQueryOptions = {},
): Promise<StrengthSessionDetail[]> {
  const days = await db
    .selectDistinct({ performedOn: workouts.performedOn })
    .from(workouts)
    .innerJoin(strengthSets, eq(strengthSets.workoutId, workouts.id))
    .where(
      and(eq(workouts.userId, userId), eq(strengthSets.exerciseId, exerciseId), outsideDeloadWeeks(options)),
    )
    .orderBy(desc(workouts.performedOn))
    .limit(limit);
  if (days.length === 0) return [];

  const sets = await db
    .select({
      workoutId: strengthSets.workoutId,
      performedOn: workouts.performedOn,
      weightKg: strengthSets.weightKg,
      reps: strengthSets.reps,
      rpe: strengthSets.rpe,
    })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .where(
      and(
        eq(workouts.userId, userId),
        eq(strengthSets.exerciseId, exerciseId),
        inArray(
          workouts.performedOn,
          days.map((d) => d.performedOn),
        ),
      ),
    )
    .orderBy(asc(workouts.createdAt), asc(strengthSets.setNumber));

  return days.map(({ performedOn }) => {
    const daySets = sets.filter((set) => set.performedOn === performedOn);
    return {
      // Latest workout of the day: stable React key and the target of "undo".
      workoutId: daySets.at(-1)?.workoutId ?? performedOn,
      performedOn,
      sets: daySets.map(({ weightKg, reps, rpe }, i) => ({ setNumber: i + 1, weightKg, reps, rpe })),
    };
  });
}

/** Cardio sessions for one exercise, newest first. */
export async function getCardioSessions(
  db: DbExecutor,
  userId: string,
  exerciseId: string,
  limit: number,
  options: SessionQueryOptions = {},
): Promise<CardioSessionDetail[]> {
  const rows = await db
    .select({
      workoutId: cardioLogs.workoutId,
      performedOn: workouts.performedOn,
      durationMin: cardioLogs.durationMin,
      speedKmh: cardioLogs.speedKmh,
      inclinePct: cardioLogs.inclinePct,
      distanceKm: cardioLogs.distanceKm,
      rpe: cardioLogs.rpe,
      avgHeartRate: cardioLogs.avgHeartRate,
      source: cardioLogs.source,
    })
    .from(cardioLogs)
    .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
    .where(and(eq(workouts.userId, userId), eq(cardioLogs.exerciseId, exerciseId), outsideDeloadWeeks(options)))
    .orderBy(desc(workouts.performedOn), desc(workouts.createdAt), desc(cardioLogs.id))
    .limit(limit);
  return rows;
}

/**
 * getStrengthSessions for several exercises in one query, keyed by exercise id (exercises
 * without sessions are absent). Same sessions, days and set order as one call per exercise.
 */
export async function getStrengthSessionsByExercise(
  db: DbExecutor,
  userId: string,
  exerciseIds: string[],
  limit: number,
  options: SessionQueryOptions = {},
): Promise<Map<string, StrengthSessionDetail[]>> {
  const ids = [...new Set(exerciseIds)];
  const result = new Map<string, StrengthSessionDetail[]>();
  if (!ids.length) return result;
  // Every set of each exercise's `limit` most recent session days (deload weeks skipped).
  const ranked = db
    .select({
      exerciseId: strengthSets.exerciseId,
      workoutId: strengthSets.workoutId,
      performedOn: workouts.performedOn,
      createdAt: workouts.createdAt,
      setNumber: strengthSets.setNumber,
      weightKg: strengthSets.weightKg,
      reps: strengthSets.reps,
      rpe: strengthSets.rpe,
      dayRank: sql<number>`dense_rank() over (partition by ${strengthSets.exerciseId} order by ${workouts.performedOn} desc)`.as("day_rank"),
    })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .where(and(eq(workouts.userId, userId), inArray(strengthSets.exerciseId, ids), outsideDeloadWeeks(options)))
    .as("ranked");
  const sets = await db.select().from(ranked).where(lte(ranked.dayRank, limit)).orderBy(asc(ranked.createdAt), asc(ranked.setNumber));

  const byExercise = new Map<string, typeof sets>();
  for (const set of sets) {
    const list = byExercise.get(set.exerciseId);
    if (list) list.push(set);
    else byExercise.set(set.exerciseId, [set]);
  }
  for (const [exerciseId, exerciseSets] of byExercise) {
    // Newest day first, like getStrengthSessions.
    const days = [...new Set(exerciseSets.map((s) => s.performedOn))].sort().reverse();
    result.set(
      exerciseId,
      days.map((performedOn) => {
        const daySets = exerciseSets.filter((set) => set.performedOn === performedOn);
        return {
          workoutId: daySets.at(-1)?.workoutId ?? performedOn,
          performedOn,
          sets: daySets.map(({ weightKg, reps, rpe }, i) => ({ setNumber: i + 1, weightKg, reps, rpe })),
        };
      }),
    );
  }
  return result;
}

/**
 * getCardioSessions for several exercises in one query, keyed by exercise id (exercises
 * without sessions are absent). Same rows and order as one call per exercise.
 */
export async function getCardioSessionsByExercise(
  db: DbExecutor,
  userId: string,
  exerciseIds: string[],
  limit: number,
  options: SessionQueryOptions = {},
): Promise<Map<string, CardioSessionDetail[]>> {
  const ids = [...new Set(exerciseIds)];
  const result = new Map<string, CardioSessionDetail[]>();
  if (!ids.length) return result;
  const ranked = db
    .select({
      exerciseId: cardioLogs.exerciseId,
      workoutId: cardioLogs.workoutId,
      performedOn: workouts.performedOn,
      durationMin: cardioLogs.durationMin,
      speedKmh: cardioLogs.speedKmh,
      inclinePct: cardioLogs.inclinePct,
      distanceKm: cardioLogs.distanceKm,
      rpe: cardioLogs.rpe,
      avgHeartRate: cardioLogs.avgHeartRate,
      source: cardioLogs.source,
      rowRank: sql<number>`row_number() over (partition by ${cardioLogs.exerciseId} order by ${workouts.performedOn} desc, ${workouts.createdAt} desc, ${cardioLogs.id} desc)`.as("row_rank"),
    })
    .from(cardioLogs)
    .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
    .where(and(eq(workouts.userId, userId), inArray(cardioLogs.exerciseId, ids), outsideDeloadWeeks(options)))
    .as("ranked");
  const rows = await db.select().from(ranked).where(lte(ranked.rowRank, limit)).orderBy(asc(ranked.rowRank));
  for (const r of rows) {
    const session: CardioSessionDetail = {
      workoutId: r.workoutId,
      performedOn: r.performedOn,
      durationMin: r.durationMin,
      speedKmh: r.speedKmh,
      inclinePct: r.inclinePct,
      distanceKm: r.distanceKm,
      rpe: r.rpe,
      avgHeartRate: r.avgHeartRate,
      source: r.source,
    };
    const list = result.get(r.exerciseId);
    if (list) list.push(session);
    else result.set(r.exerciseId, [session]);
  }
  return result;
}

/** Strength sets of one exercise with the same reps: their heaviest weight above 0 (null: none). */
export interface StrengthBestGroup {
  exerciseId: string;
  reps: number;
  maxWeightKg: number | null;
}

/** Longest duration and fastest speed of one exercise's cardio logs. */
export interface CardioBestGroup {
  exerciseId: string;
  maxDurationMin: number | null;
  maxSpeedKmh: number | null;
}

/**
 * Finishes getPreviousBests with the domain formulas. Within one reps count the heaviest set
 * also has the best Epley 1RM (w × a constant factor is monotone in w, even in floating point),
 * so one row per (exercise, reps) gives exactly the maxima of a pass over every set.
 */
export function previousBestsFromGroups(
  exerciseIds: string[],
  strength: StrengthBestGroup[],
  cardio: CardioBestGroup[],
): Record<string, PreviousBests> {
  const result: Record<string, PreviousBests> = {};
  for (const id of exerciseIds) result[id] = { maxWeightKg: null, maxE1rm: null, maxDurationMin: null, maxSpeedKmh: null };
  for (const g of strength) {
    const best = result[g.exerciseId];
    if (!best || g.maxWeightKg === null) continue;
    best.maxWeightKg = Math.max(best.maxWeightKg ?? 0, g.maxWeightKg);
    const e1rm = epley1RM(g.maxWeightKg, g.reps);
    if (e1rm > 0) best.maxE1rm = Math.max(best.maxE1rm ?? 0, e1rm);
  }
  for (const g of cardio) {
    const best = result[g.exerciseId];
    if (!best) continue;
    if (g.maxDurationMin !== null) best.maxDurationMin = Math.max(best.maxDurationMin ?? 0, g.maxDurationMin);
    if (g.maxSpeedKmh !== null) best.maxSpeedKmh = Math.max(best.maxSpeedKmh ?? 0, g.maxSpeedKmh);
  }
  return result;
}

/**
 * Best marks per exercise across all history (computed with the domain formulas).
 * `exceptWorkoutId`: leave one workout out (the bests a session is judged against when it is edited).
 * The maxima are taken in SQL: one row per (exercise, reps) and per cardio exercise, not per set.
 */
export async function getPreviousBests(
  db: DbExecutor,
  userId: string,
  exerciseIds: string[],
  exceptWorkoutId?: string,
): Promise<Record<string, PreviousBests>> {
  if (exerciseIds.length === 0) return {};
  const others = exceptWorkoutId ? ne(workouts.id, exceptWorkoutId) : undefined;
  const [strength, cardio] = await Promise.all([
    db
      .select({
        exerciseId: strengthSets.exerciseId,
        reps: strengthSets.reps,
        maxWeightKg: sql<number | null>`max(${strengthSets.weightKg}) filter (where ${strengthSets.weightKg} > 0)`.mapWith(Number),
      })
      .from(strengthSets)
      .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
      .where(and(eq(workouts.userId, userId), inArray(strengthSets.exerciseId, exerciseIds), others))
      .groupBy(strengthSets.exerciseId, strengthSets.reps),
    db
      .select({
        exerciseId: cardioLogs.exerciseId,
        maxDurationMin: sql<number | null>`max(${cardioLogs.durationMin})`.mapWith(Number),
        maxSpeedKmh: sql<number | null>`max(${cardioLogs.speedKmh})`.mapWith(Number),
      })
      .from(cardioLogs)
      .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
      .where(and(eq(workouts.userId, userId), inArray(cardioLogs.exerciseId, exerciseIds), others))
      .groupBy(cardioLogs.exerciseId),
  ]);
  return previousBestsFromGroups(exerciseIds, strength, cardio);
}

/** Strength sets with the same muscle group, weight and reps (they earn the same XP each). */
export interface StrengthXpGroup extends XpStrengthEntry {
  sets: number;
}

/** Cardio logs with the same XP inputs (they earn the same XP each). */
export interface CardioXpGroup extends XpCardioEntry {
  logs: number;
}

/**
 * Skill XP from grouped logs with the domain formulas: the same sum accumulateSkillXp makes
 * over one entry per set and per log (each group adds its per-entry XP times its size).
 */
export function skillXpFromGroups(strength: StrengthXpGroup[], cardio: CardioXpGroup[]): SkillXp {
  const result = emptySkillXp();
  for (const g of strength) result[g.muscleGroup] += strengthSetXp(g.weightKg, g.reps) * g.sets;
  for (const g of cardio) result.cardio += cardioXp(g.durationMin, g.inclinePct, g.speedKmh, g) * g.logs;
  return result;
}

/**
 * Skill XP per muscle group across all history. The sets and logs are grouped in SQL by the
 * inputs of the XP formulas, so the rows read grow with the distinct weight × reps (and cardio
 * settings) the user logs, not with every set ever logged; the formulas themselves run in the
 * domain, unchanged. Cardio logs too short to earn XP are left out and durations are capped at
 * MAX_CARDIO_XP_MINUTES before grouping: cardioXp gives them the same XP either way.
 * Memoised per page render on the pool (requestMemo.ts): the player level and the skills both need it.
 */
export const getSkillXpTotals = memoizePoolRead(async (db: DbExecutor, userId: string): Promise<SkillXp> => {
  const xpMinutes = sql`least(${cardioLogs.durationMin}, ${sql.raw(String(MAX_CARDIO_XP_MINUTES))})`;
  const [strength, cardio] = await Promise.all([
    db
      .select({ muscleGroup: exercises.muscleGroup, weightKg: strengthSets.weightKg, reps: strengthSets.reps, sets: count() })
      .from(strengthSets)
      .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
      .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
      .where(eq(workouts.userId, userId))
      .groupBy(exercises.muscleGroup, strengthSets.weightKg, strengthSets.reps),
    db
      .select({
        durationMin: sql<number>`${xpMinutes}`.mapWith(Number),
        inclinePct: cardioLogs.inclinePct,
        speedKmh: cardioLogs.speedKmh,
        rpe: cardioLogs.rpe,
        name: exercises.name,
        equipment: exercises.equipment,
        cardioType: exercises.cardioType,
        logs: count(),
      })
      .from(cardioLogs)
      .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
      .innerJoin(exercises, eq(exercises.id, cardioLogs.exerciseId))
      .where(and(eq(workouts.userId, userId), gte(cardioLogs.durationMin, MIN_CARDIO_MINUTES)))
      .groupBy(
        xpMinutes,
        cardioLogs.inclinePct,
        cardioLogs.speedKmh,
        cardioLogs.rpe,
        exercises.name,
        exercises.equipment,
        exercises.cardioType,
      ),
  ]);
  return skillXpFromGroups(
    strength,
    cardio.map(({ name, equipment, cardioType, ...group }) => ({ ...group, cardioType: cardioTypeOf({ name, equipment, cardioType }) })),
  );
});

export async function countWorkouts(db: DbExecutor, userId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(workouts).where(eq(workouts.userId, userId));
  return row?.n ?? 0;
}

export async function getTrainedDatesBetween(db: DbExecutor, userId: string, start: string, end: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ performedOn: workouts.performedOn })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), between(workouts.performedOn, start, end)));
  return rows.map((r) => r.performedOn);
}

/**
 * Distinct trained dates in `[start, end]` of each of `userIds` in one query, keyed by user id
 * (users without workouts are absent).
 *
 * `onTimeOnly`: a date counts only if that workout has a strength set or cardio log made
 * before the end of the next day (`logged_at < performed_on + 2` at local midnight in the app
 * time zone, the same grace as the duo bonus). This stops back-filling a closed week; watch
 * imports keep their real session end time, so they count when they happened.
 */
export async function getTrainedDatesForUsers(
  db: DbExecutor,
  userIds: string[],
  start: string,
  end: string,
  { onTimeOnly = false }: { onTimeOnly?: boolean } = {},
): Promise<Map<string, string[]>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map();
  const rows = await db
    .selectDistinct({ userId: workouts.userId, performedOn: workouts.performedOn })
    .from(workouts)
    .where(trainedDaysWhere(ids, start, end, onTimeOnly))
    .orderBy(asc(workouts.userId), asc(workouts.performedOn));
  const result = new Map<string, string[]>();
  for (const r of rows) {
    const dates = result.get(r.userId);
    if (dates) dates.push(r.performedOn);
    else result.set(r.userId, [r.performedOn]);
  }
  return result;
}

/** A workout with at least one log made before the end of the day after it (see getTrainedDatesForUsers). */
function loggedOnTime(): SQL {
  const cutoff = sql`((${workouts.performedOn} + 2)::timestamp at time zone ${appTimeZoneName()}::text)`;
  return sql`(
      exists (select 1 from ${strengthSets} where ${strengthSets.workoutId} = ${workouts.id} and ${strengthSets.loggedAt} < ${cutoff})
      or exists (select 1 from ${cardioLogs} where ${cardioLogs.workoutId} = ${workouts.id} and ${cardioLogs.loggedAt} < ${cutoff})
    )`;
}

/** Workouts of `ids` in `[start, end]`, optionally only those logged on time (see getTrainedDatesForUsers). */
function trainedDaysWhere(ids: string[], start: string, end: string, onTimeOnly: boolean): SQL {
  const conditions = [inArray(workouts.userId, ids), between(workouts.performedOn, start, end)];
  if (onTimeOnly) conditions.push(loggedOnTime());
  return and(...conditions)!;
}

/**
 * SQL subquery (for aggregate rankings): one row `(user_id, days)` per user of `userIdsSql`
 * (a `select user_id …`) with the number of distinct dates in `[start, end]` trained on time.
 * Users without such workouts have no row.
 */
export function onTimeTrainedDaysByUserSql(userIdsSql: SQL, start: string, end: string): SQL {
  return sql`select ${workouts.userId} as user_id, count(distinct ${workouts.performedOn})::int as days
    from ${workouts}
    where ${workouts.userId} in (${userIdsSql}) and ${workouts.performedOn} between ${start} and ${end} and ${loggedOnTime()}
    group by ${workouts.userId}`;
}

/**
 * Number of distinct trained dates in `[start, end]` of each of `userIds`, counted in SQL in
 * one query (users without workouts are absent). `onTimeOnly` as in getTrainedDatesForUsers.
 */
export async function countTrainedDaysForUsers(
  db: DbExecutor,
  userIds: string[],
  start: string,
  end: string,
  { onTimeOnly = false }: { onTimeOnly?: boolean } = {},
): Promise<Map<string, number>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map();
  const rows = await db
    .select({ userId: workouts.userId, days: countDistinct(workouts.performedOn) })
    .from(workouts)
    .where(trainedDaysWhere(ids, start, end, onTimeOnly))
    .groupBy(workouts.userId);
  return new Map(rows.map((r) => [r.userId, r.days]));
}

/**
 * Distinct training dates of the user (all time, or in `[start, end]`). Dates, not workouts:
 * four exercises logged separately on one day are one training day.
 */
export async function countTrainingDays(
  db: DbExecutor,
  userId: string,
  range?: { start: string; end: string },
): Promise<number> {
  const [row] = await db
    .select({ n: countDistinct(workouts.performedOn) })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), range ? between(workouts.performedOn, range.start, range.end) : undefined));
  return row?.n ?? 0;
}

/**
 * Days in `[start, end]` with cardio that counts as a session (at least MIN_CARDIO_MINUTES in
 * one log): two short logs on one day are not two sessions.
 */
export async function countCardioBetween(db: DbExecutor, userId: string, start: string, end: string): Promise<number> {
  const [row] = await db
    .select({ n: countDistinct(workouts.performedOn) })
    .from(cardioLogs)
    .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
    .where(
      and(
        eq(workouts.userId, userId),
        between(workouts.performedOn, start, end),
        gte(cardioLogs.durationMin, MIN_CARDIO_MINUTES),
      ),
    );
  return row?.n ?? 0;
}

/** Client keys among `keys` already saved in the workout (strength sets and cardio logs). */
export async function getSavedClientKeys(db: DbExecutor, workoutId: string, keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const [sets, logs] = await Promise.all([
    db
      .select({ key: strengthSets.clientKey })
      .from(strengthSets)
      .where(and(eq(strengthSets.workoutId, workoutId), inArray(strengthSets.clientKey, keys))),
    db
      .select({ key: cardioLogs.clientKey })
      .from(cardioLogs)
      .where(and(eq(cardioLogs.workoutId, workoutId), inArray(cardioLogs.clientKey, keys))),
  ]);
  return new Set([...sets, ...logs].flatMap((r) => (r.key ? [r.key] : [])));
}

/**
 * Whether the workout has a strength set or cardio log with `logged_at >= since` (app logs
 * carry their transaction time, watch imports the session end time).
 */
export async function hasLogSince(db: DbExecutor, workoutId: string, since: Date): Promise<boolean> {
  const ts = sql`${since.toISOString()}::timestamptz`;
  const rows = await db.execute<{ found: boolean }>(sql`
    select (
      exists (select 1 from ${strengthSets} where ${strengthSets.workoutId} = ${workoutId} and ${strengthSets.loggedAt} >= ${ts})
      or exists (select 1 from ${cardioLogs} where ${cardioLogs.workoutId} = ${workoutId} and ${cardioLogs.loggedAt} >= ${ts})
    ) as found
  `);
  return Boolean(rows[0]?.found);
}

/**
 * `logged_at` (as text, microseconds kept) of the workout's earliest strength set or cardio
 * log with `logged_at >= since`, or null when there is none.
 */
export async function firstLogSince(db: DbExecutor, workoutId: string, since: Date): Promise<string | null> {
  const ts = sql`${since.toISOString()}::timestamptz`;
  const rows = await db.execute<{ first: string | null }>(sql`
    select (min(logged_at))::text as first from (
      select ${strengthSets.loggedAt} as logged_at from ${strengthSets} where ${strengthSets.workoutId} = ${workoutId} and ${strengthSets.loggedAt} >= ${ts}
      union all
      select ${cardioLogs.loggedAt} from ${cardioLogs} where ${cardioLogs.workoutId} = ${workoutId} and ${cardioLogs.loggedAt} >= ${ts}
    ) logs
  `);
  return rows[0]?.first ?? null;
}

export async function getExerciseIdsLoggedOn(db: DbExecutor, userId: string, date: string): Promise<string[]> {
  const rows = await db.execute<{ exercise_id: string }>(sql`
    select s.exercise_id from ${strengthSets} s join ${workouts} w on w.id = s.workout_id
      where w.user_id = ${userId} and w.performed_on = ${date}
    union
    select c.exercise_id from ${cardioLogs} c join ${workouts} w on w.id = c.workout_id
      where w.user_id = ${userId} and w.performed_on = ${date}
  `);
  return Array.from(rows, (r) => r.exercise_id);
}

/**
 * getExerciseIdsLoggedOn for every date in `[start, end]` in one query, keyed by date
 * (dates without logs are absent).
 */
export async function getExerciseIdsLoggedBetween(db: DbExecutor, userId: string, start: string, end: string): Promise<Map<string, string[]>> {
  const rows = await db.execute<{ performed_on: string; exercise_id: string }>(sql`
    select w.performed_on::text as performed_on, s.exercise_id from ${strengthSets} s join ${workouts} w on w.id = s.workout_id
      where w.user_id = ${userId} and w.performed_on between ${start} and ${end}
    union
    select w.performed_on::text as performed_on, c.exercise_id from ${cardioLogs} c join ${workouts} w on w.id = c.workout_id
      where w.user_id = ${userId} and w.performed_on between ${start} and ${end}
  `);
  const byDate = new Map<string, string[]>();
  for (const { performed_on: date, exercise_id: exerciseId } of rows) {
    const list = byDate.get(date);
    if (list) list.push(exerciseId);
    else byDate.set(date, [exerciseId]);
  }
  return byDate;
}

export async function getLastWorkoutDate(db: DbExecutor, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ performedOn: workouts.performedOn })
    .from(workouts)
    .where(eq(workouts.userId, userId))
    .orderBy(desc(workouts.performedOn))
    .limit(1);
  return row?.performedOn ?? null;
}

/** Google Health ids already imported or linked for this user (workouts and cardio logs). */
export async function getKnownExternalIds(db: DbExecutor, userId: string): Promise<Set<string>> {
  const rows = await db.execute<{ external_id: string }>(sql`
    select w.external_id from ${workouts} w where w.user_id = ${userId} and w.external_id is not null
    union
    select c.external_id from ${cardioLogs} c join ${workouts} w on w.id = c.workout_id
      where w.user_id = ${userId} and c.external_id is not null
  `);
  return new Set(Array.from(rows, (r) => r.external_id));
}

/** App-logged entries between two dates that a watch session could duplicate. */
export async function getAppLogCandidates(db: DbExecutor, userId: string, start: string, end: string) {
  const cardio = await db
    .select({
      id: cardioLogs.id,
      workoutId: cardioLogs.workoutId,
      exerciseSlug: exercises.slug,
      loggedAt: cardioLogs.loggedAt,
      performedOn: workouts.performedOn,
    })
    .from(cardioLogs)
    .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
    .innerJoin(exercises, eq(exercises.id, cardioLogs.exerciseId))
    .where(
      and(
        eq(workouts.userId, userId),
        eq(cardioLogs.source, "app"),
        sql`${cardioLogs.externalId} is null`,
        between(workouts.performedOn, start, end),
      ),
    );
  const strength = await db
    .selectDistinct({ workoutId: workouts.id, performedOn: workouts.performedOn, loggedAt: workouts.createdAt })
    .from(workouts)
    .innerJoin(strengthSets, eq(strengthSets.workoutId, workouts.id))
    .where(
      and(
        eq(workouts.userId, userId),
        eq(workouts.source, "app"),
        sql`${workouts.externalId} is null`,
        between(workouts.performedOn, start, end),
      ),
    );
  return [
    ...cardio.map((c) => ({ ...c, kind: "cardio" as const })),
    ...strength.map((w) => ({ id: w.workoutId, workoutId: w.workoutId, exerciseSlug: null, loggedAt: w.loggedAt, performedOn: w.performedOn, kind: "strength" as const })),
  ];
}
