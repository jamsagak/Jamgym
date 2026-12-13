import { and, between, count, desc, eq, like, or, sql, sum } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { achievements, trainingInvites, workouts, type AchievementRow } from "@/db/schema";
import { buildAchievementLog, type AchievementCategory, type AchievementLog } from "@/domain/achievementLog";
import type { AchievementCandidate } from "@/domain/achievements";
import { addDays, isoWeekKey, isoWeekRange, isoDayOfWeek } from "@/domain/dates";
import { computeWeeklyMissions, type Mission } from "@/domain/missions";
import { trainingStreak } from "@/domain/streak";
import { MUSCLE_GROUP_LABELS, MUSCLE_GROUPS, type MuscleGroup } from "@/domain/types";
import { accumulateSkillXp, levelProgress, totalXp, type LevelProgress, type SkillXp } from "@/domain/xp";
import { appTimeZone, today } from "../clock";
import { getActiveRoutineRow, getPastRoutinePeriods, routineStartedOn } from "../routines/repository";
import { getProfileRow } from "../athlete/repository";
import { getStepsForMissions } from "../body/repository";
import {
  countCardioBetween,
  getExerciseIdsLoggedOn,
  getTrainedDatesBetween,
  getXpEntries,
} from "../workouts/repository";

export interface UnlockedAchievement {
  code: string;
  title: string;
  description: string;
  xp: number;
}

export async function getSkillXp(userId: string, db: DbExecutor = getDb()): Promise<SkillXp> {
  const entries = await getXpEntries(db, userId);
  return accumulateSkillXp(entries.strength, entries.cardio);
}

export interface Skill extends LevelProgress {
  muscleGroup: MuscleGroup;
  label: string;
}

export async function getSkills(userId: string, db: DbExecutor = getDb()): Promise<Skill[]> {
  const xp = await getSkillXp(userId, db);
  return MUSCLE_GROUPS.map((m) => ({ muscleGroup: m, label: MUSCLE_GROUP_LABELS[m], ...levelProgress(xp[m]) }));
}

/** Player level: all skill XP plus bonus XP from achievements. */
export async function getPlayerLevel(userId: string, db: DbExecutor = getDb()): Promise<LevelProgress> {
  const skills = await getSkillXp(userId, db);
  const [bonus] = await db
    .select({ xp: sum(achievements.xp).mapWith(Number) })
    .from(achievements)
    .where(eq(achievements.userId, userId));
  return levelProgress(totalXp(skills) + (bonus?.xp ?? 0));
}

export async function listAchievements(userId: string, limit?: number, db: DbExecutor = getDb()): Promise<AchievementRow[]> {
  const query = db
    .select()
    .from(achievements)
    .where(eq(achievements.userId, userId))
    .orderBy(desc(achievements.unlockedAt), desc(achievements.code));
  return limit ? query.limit(limit) : query;
}

/** Number of achievements and the bonus XP they gave. */
export async function getAchievementTotals(userId: string, db: DbExecutor = getDb()): Promise<{ count: number; xp: number }> {
  const [row] = await db
    .select({ count: count(), xp: sum(achievements.xp).mapWith(Number) })
    .from(achievements)
    .where(eq(achievements.userId, userId));
  return { count: row?.count ?? 0, xp: row?.xp ?? 0 };
}

/** The "Logros" page: every achievement of the athlete, grouped by month, optionally filtered. */
export async function getAchievementLog(
  userId: string,
  {
    include,
    ...options
  }: {
    category?: AchievementCategory | null;
    limit?: number;
    /** Server-side filter by code (a friend's view hides what their privacy settings do not share). */
    include?: (code: string) => boolean;
  } = {},
  db: DbExecutor = getDb(),
): Promise<AchievementLog> {
  const rows = await db
    .select({
      id: achievements.id,
      code: achievements.code,
      title: achievements.title,
      description: achievements.description,
      xp: achievements.xp,
      unlockedAt: achievements.unlockedAt,
      workoutSource: workouts.source,
    })
    .from(achievements)
    .leftJoin(workouts, eq(workouts.id, achievements.workoutId))
    .where(eq(achievements.userId, userId));
  return buildAchievementLog(
    rows
      .filter((a) => !include || include(a.code))
      .map(({ workoutSource, ...a }) => ({ ...a, fromWatch: workoutSource === "google_health" })),
    { ...options, timeZone: appTimeZone() },
  );
}

/**
 * Personal-record achievement codes (isPersonalRecordCode in SQL). Explicit prefixes: in
 * `like 'pr_%'` the `_` is a wildcard that would also match codes such as "pro…".
 */
export const isRecordCode = or(
  like(achievements.code, "pr\\_weight:%"),
  like(achievements.code, "pr\\_e1rm:%"),
  like(achievements.code, "pr\\_cardio\\_duration:%"),
  like(achievements.code, "pr\\_cardio\\_speed:%"),
);

export async function listRecentRecords(userId: string, limit: number, db: DbExecutor = getDb()): Promise<AchievementRow[]> {
  return db
    .select()
    .from(achievements)
    .where(
      and(
        eq(achievements.userId, userId),
        isRecordCode,
      ),
    )
    .orderBy(desc(achievements.unlockedAt))
    .limit(limit);
}

/**
 * Inserts candidates idempotently (codes are unique per user); returns only the ones unlocked right now.
 * `unlockedAt` (a Postgres timestamptz as text, microseconds kept) overrides the default
 * now(): awards made for another user's log carry that log's time, so undoing a later log
 * of theirs (which deletes by `unlocked_at >=` its time) leaves them alone.
 */
export async function awardAchievements(
  db: DbExecutor,
  userId: string,
  candidates: AchievementCandidate[],
  workoutId: string | null,
  unlockedAt?: string,
): Promise<UnlockedAchievement[]> {
  if (candidates.length === 0) return [];
  const stamp = unlockedAt ? { unlockedAt: sql`${unlockedAt}::timestamptz` } : {};
  const inserted = await db
    .insert(achievements)
    .values(candidates.map((c) => ({ ...c, userId, workoutId, ...stamp })))
    .onConflictDoNothing({ target: [achievements.userId, achievements.code] })
    .returning({
      code: achievements.code,
      title: achievements.title,
      description: achievements.description,
      xp: achievements.xp,
    });
  return inserted;
}

async function countPrsBetween(db: DbExecutor, userId: string, start: string, end: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(achievements)
    .innerJoin(workouts, eq(workouts.id, achievements.workoutId))
    .where(and(eq(achievements.userId, userId), isRecordCode, between(workouts.performedOn, start, end)));
  return row?.n ?? 0;
}

/**
 * Duo bonuses (`duo:<date>`) with a date in [start, end]. `like 'duo:%'` never matches the
 * `duos:<n>` milestones (and `_` must not be used: it is a LIKE wildcard).
 */
export async function countDuosBetween(db: DbExecutor, userId: string, start: string, end: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(achievements)
    .where(and(eq(achievements.userId, userId), like(achievements.code, "duo:%"), between(achievements.code, `duo:${start}`, `duo:${end}`)));
  return row?.n ?? 0;
}

/** Whether the user is a party to an accepted training invite dated in [start, end]. */
async function hasAcceptedInviteBetween(db: DbExecutor, userId: string, start: string, end: string): Promise<boolean> {
  const [row] = await db
    .select({ found: sql<number>`1` })
    .from(trainingInvites)
    .where(
      and(
        or(eq(trainingInvites.inviterId, userId), eq(trainingInvites.inviteeId, userId)),
        eq(trainingInvites.status, "accepted"),
        between(trainingInvites.sessionDate, start, end),
      ),
    )
    .limit(1);
  return Boolean(row);
}

export interface WeeklyMissions {
  weekKey: string;
  missions: Mission[];
}

/** Missions of the ISO week containing `date` (defaults to today). */
export async function getWeeklyMissions(
  userId: string,
  date: string = today(),
  db: DbExecutor = getDb(),
): Promise<WeeklyMissions> {
  const { start, end } = isoWeekRange(date);
  const [profile, routine, trainedDates, prs, cardio, loggedToday, steps, duos, hasSession] = await Promise.all([
    getProfileRow(db, userId),
    getActiveRoutineRow(db, userId),
    getTrainedDatesBetween(db, userId, start, end),
    countPrsBetween(db, userId, start, end),
    countCardioBetween(db, userId, start, end),
    getExerciseIdsLoggedOn(db, userId, date),
    // The steps mission appears only for athletes who synced steps in the last 2 weeks.
    getStepsForMissions(db, userId, start, end, addDays(date, -14)),
    countDuosBetween(db, userId, start, end),
    // The train-together mission appears only in weeks with an agreed session.
    hasAcceptedInviteBetween(db, userId, start, end),
  ]);
  const todayDay = routine?.days.find((d) => d.dayOfWeek === isoDayOfWeek(date));
  return {
    weekKey: isoWeekKey(date),
    missions: computeWeeklyMissions({
      daysPerWeek: profile?.daysPerWeek ?? null,
      trainedDates,
      prsThisWeek: prs,
      cardioSessionsThisWeek: cardio,
      todayRoutineExerciseIds: todayDay?.exercises.map((e) => e.exerciseId) ?? [],
      todayLoggedExerciseIds: loggedToday,
      stepsThisWeek: steps,
      duoSessionsThisWeek: duos,
      hasSessionThisWeek: hasSession,
    }),
  };
}

/**
 * Current streak of scheduled training days completed: the active routine's weekdays since it
 * became active, then the weekdays of the routines it replaced (so a switch keeps the streak).
 * 0 without an active routine.
 */
export async function getTrainingStreak(userId: string, date: string = today(), db: DbExecutor = getDb()): Promise<number> {
  const routine = await getActiveRoutineRow(db, userId);
  if (!routine) return 0;
  const startedOn = routineStartedOn(routine);
  if (startedOn > date) return 0;
  const previous = (await getPastRoutinePeriods(db, userId)).filter((p) => p.from <= startedOn);
  // The domain walks back at most ~2 years.
  const oldest = previous.reduce((min, p) => (p.from < min ? p.from : min), startedOn);
  const from = oldest > addDays(date, -800) ? oldest : addDays(date, -800);
  return trainingStreak({
    scheduledDays: routine.days.map((d) => d.dayOfWeek),
    trainedDates: await getTrainedDatesBetween(db, userId, from, date),
    today: date,
    routineStartedOn: startedOn,
    previous: previous.map((p) => ({ days: p.days.map((d) => d.dayOfWeek), from: p.from, until: p.until })),
  });
}
