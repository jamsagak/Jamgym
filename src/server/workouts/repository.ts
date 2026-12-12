/**
 * Read queries over workouts, sets and cardio logs. Every function takes the
 * executor (so it can run inside a transaction) and the user whose data it reads:
 * sets and cardio logs are scoped through their workout (`workouts.user_id`).
 */
import { and, asc, between, count, countDistinct, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { cardioLogs, exercises, strengthSets, workouts } from "@/db/schema";
import type { PreviousBests } from "@/domain/achievements";
import { epley1RM } from "@/domain/oneRepMax";
import { CYCLE_WEEKS, DELOAD_WEEK_INDEX } from "@/domain/periodization";
import type { CardioSession, StrengthSession } from "@/domain/progression";
import type { XpCardioEntry, XpStrengthEntry } from "@/domain/xp";
import { appTimeZoneName } from "../clock";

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
}

function outsideDeloadWeeks(anchor: string | null | undefined): SQL | undefined {
  if (!anchor) return undefined;
  const days = sql`(${workouts.performedOn} - ${anchor}::date)`;
  return sql`not (${days} >= 0 and (${days} / 7) % ${sql.raw(String(CYCLE_WEEKS))} = ${sql.raw(String(DELOAD_WEEK_INDEX))})`;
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
      and(eq(workouts.userId, userId), eq(strengthSets.exerciseId, exerciseId), outsideDeloadWeeks(options.skipDeloadWeeksOf)),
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
    .where(and(eq(workouts.userId, userId), eq(cardioLogs.exerciseId, exerciseId), outsideDeloadWeeks(options.skipDeloadWeeksOf)))
    .orderBy(desc(workouts.performedOn), desc(workouts.createdAt), desc(cardioLogs.id))
    .limit(limit);
  return rows;
}

/** Best marks per exercise across all history (computed with the domain formulas). */
export async function getPreviousBests(
  db: DbExecutor,
  userId: string,
  exerciseIds: string[],
): Promise<Record<string, PreviousBests>> {
  const result: Record<string, PreviousBests> = {};
  if (exerciseIds.length === 0) return result;
  for (const id of exerciseIds) result[id] = { maxWeightKg: null, maxE1rm: null, maxDurationMin: null, maxSpeedKmh: null };

  const sets = await db
    .select({ exerciseId: strengthSets.exerciseId, weightKg: strengthSets.weightKg, reps: strengthSets.reps })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .where(and(eq(workouts.userId, userId), inArray(strengthSets.exerciseId, exerciseIds)));
  for (const s of sets) {
    const best = result[s.exerciseId]!;
    if (s.weightKg > 0) best.maxWeightKg = Math.max(best.maxWeightKg ?? 0, s.weightKg);
    const e1rm = epley1RM(s.weightKg, s.reps);
    if (e1rm > 0) best.maxE1rm = Math.max(best.maxE1rm ?? 0, e1rm);
  }

  const logs = await db
    .select({ exerciseId: cardioLogs.exerciseId, durationMin: cardioLogs.durationMin, speedKmh: cardioLogs.speedKmh })
    .from(cardioLogs)
    .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
    .where(and(eq(workouts.userId, userId), inArray(cardioLogs.exerciseId, exerciseIds)));
  for (const l of logs) {
    const best = result[l.exerciseId]!;
    best.maxDurationMin = Math.max(best.maxDurationMin ?? 0, l.durationMin);
    best.maxSpeedKmh = Math.max(best.maxSpeedKmh ?? 0, l.speedKmh);
  }
  return result;
}

/** Everything needed to compute skill XP with the domain functions. */
export async function getXpEntries(
  db: DbExecutor,
  userId: string,
): Promise<{ strength: XpStrengthEntry[]; cardio: XpCardioEntry[] }> {
  const strength = await db
    .select({ muscleGroup: exercises.muscleGroup, weightKg: strengthSets.weightKg, reps: strengthSets.reps })
    .from(strengthSets)
    .innerJoin(workouts, eq(workouts.id, strengthSets.workoutId))
    .innerJoin(exercises, eq(exercises.id, strengthSets.exerciseId))
    .where(eq(workouts.userId, userId));
  const cardio = await db
    .select({ durationMin: cardioLogs.durationMin, inclinePct: cardioLogs.inclinePct, speedKmh: cardioLogs.speedKmh })
    .from(cardioLogs)
    .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
    .where(eq(workouts.userId, userId));
  return { strength, cardio };
}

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
  const conditions = [inArray(workouts.userId, ids), between(workouts.performedOn, start, end)];
  if (onTimeOnly) {
    const cutoff = sql`((${workouts.performedOn} + 2)::timestamp at time zone ${appTimeZoneName()}::text)`;
    conditions.push(sql`(
      exists (select 1 from ${strengthSets} where ${strengthSets.workoutId} = ${workouts.id} and ${strengthSets.loggedAt} < ${cutoff})
      or exists (select 1 from ${cardioLogs} where ${cardioLogs.workoutId} = ${workouts.id} and ${cardioLogs.loggedAt} < ${cutoff})
    )`);
  }
  const rows = await db
    .selectDistinct({ userId: workouts.userId, performedOn: workouts.performedOn })
    .from(workouts)
    .where(and(...conditions))
    .orderBy(asc(workouts.userId), asc(workouts.performedOn));
  const result = new Map<string, string[]>();
  for (const r of rows) {
    const dates = result.get(r.userId);
    if (dates) dates.push(r.performedOn);
    else result.set(r.userId, [r.performedOn]);
  }
  return result;
}

export async function countWorkoutsBetween(db: DbExecutor, userId: string, start: string, end: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), between(workouts.performedOn, start, end)));
  return row?.n ?? 0;
}

export async function countCardioBetween(db: DbExecutor, userId: string, start: string, end: string): Promise<number> {
  const [row] = await db
    .select({ n: countDistinct(cardioLogs.id) })
    .from(cardioLogs)
    .innerJoin(workouts, eq(workouts.id, cardioLogs.workoutId))
    .where(and(eq(workouts.userId, userId), between(workouts.performedOn, start, end)));
  return row?.n ?? 0;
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
