/**
 * TNT Wrapped: one member's year in numbers (domain/wrapped.ts turns them into slides).
 * Only the member's own data; the one other person it names is their top training partner,
 * by display name, and only while they are still friends. Nothing here is stored: the recap
 * is computed on the fly from year-bounded SQL aggregates.
 */
import { getDb, type DbExecutor } from "@/db/client";
import { computeAttendance, visitXp } from "@/domain/attendance";
import { bestTrainingStreakInRange, wrappedYearFor, yearRange, type WrappedData } from "@/domain/wrapped";
import { totalXp } from "@/domain/xp";
import { getProfileRow } from "../athlete/repository";
import { listGoals } from "../attendance/repository";
import { today } from "../clock";
import { getPlayerLevel } from "../gamification/service";
import { getActiveRoutineRow, getPastRoutinePeriods, routineStartedOn } from "../routines/repository";
import { relationBetween } from "../social/access";
import { getPublicPeople } from "../together/people";
import { getTrainedDatesBetween } from "../workouts/repository";
import {
  countRecordsIn,
  getAchievementXpIn,
  getFavoriteExercise,
  getHeaviestLift,
  getSkillXpIn,
  getTopMuscleGroup,
  getTrainingTotals,
  getWeighInSpan,
  hasActivityIn,
  listTogetherPartners,
  listVisitDatesIn,
  type YearRange,
} from "./repository";

/** Partners checked (most sessions first) until one is still a friend. */
const PARTNER_CANDIDATES = 5;

/**
 * The Hoy banner: the Wrapped year open on `date` when the member has a workout or a gym visit
 * in it; null outside the December–January window or without activity that year.
 */
export async function getWrappedBanner(userId: string, date: string = today(), db: DbExecutor = getDb()): Promise<{ year: number } | null> {
  const year = wrappedYearFor(date);
  if (year === null) return null;
  return (await hasActivityIn(db, userId, yearRange(year))) ? { year } : null;
}

/** Gym visits of the year: total, best month and the longest attendance streak inside the year. */
async function visitsOfYear(db: DbExecutor, userId: string, range: YearRange, date: string): Promise<WrappedData["visits"]> {
  const [visits, goals] = await Promise.all([listVisitDatesIn(db, userId, range), listGoals(db, userId)]);
  if (visits.length === 0) return { total: 0, bestMonth: null, bestStreakWeeks: 0 };
  const perMonth = new Map<number, number>();
  for (const d of visits) {
    const month = Number(d.slice(5, 7));
    perMonth.set(month, (perMonth.get(month) ?? 0) + 1);
  }
  // Most visits; a tie goes to the earlier month.
  let bestMonth: { month: number; visits: number } | null = null;
  for (const [month, n] of [...perMonth].sort((a, b) => a[0] - b[0])) {
    if (!bestMonth || n > bestMonth.visits) bestMonth = { month, visits: n };
  }
  // Only this year's visits, walked from the year's last day (or today, mid-year): a streak inside the year.
  const until = date < range.end ? date : range.end;
  const summary = computeAttendance({ visits, goals, today: until });
  return { total: visits.length, bestMonth, bestStreakWeeks: summary.bestStreakWeeks };
}

/**
 * Longest training streak reached during the year, with the routines active over time (the
 * same schedule rules as getTrainingStreak). Without an active routine, the latest replaced
 * one stands in as the current schedule.
 */
async function bestStreakOfYear(db: DbExecutor, userId: string, range: YearRange): Promise<number> {
  const [routine, periods] = await Promise.all([getActiveRoutineRow(db, userId), getPastRoutinePeriods(db, userId)]);
  let current: { days: number[]; startedOn: string } | null = routine
    ? { days: routine.days.map((d) => d.dayOfWeek), startedOn: routineStartedOn(routine) }
    : null;
  let previous = periods;
  if (!current) {
    const [latest, ...rest] = periods;
    if (!latest) return 0;
    current = { days: latest.days.map((d) => d.dayOfWeek), startedOn: latest.from };
    previous = rest;
  }
  const startedOn = current.startedOn;
  const past = previous.filter((p) => p.from <= startedOn);
  const oldest = past.reduce((min, p) => (p.from < min ? p.from : min), startedOn < range.start ? startedOn : range.start);
  const trainedDates = await getTrainedDatesBetween(db, userId, oldest, range.end);
  return bestTrainingStreakInRange(
    {
      scheduledDays: current.days,
      trainedDates,
      routineStartedOn: startedOn,
      previous: past.map((p) => ({ days: p.days.map((d) => d.dayOfWeek), from: p.from, until: p.until })),
    },
    range.start,
    range.end,
  );
}

/** Top training partner of the year who is still a friend (display name only). */
async function partnerOfYear(db: DbExecutor, userId: string, range: YearRange): Promise<WrappedData["partner"]> {
  const candidates = await listTogetherPartners(db, userId, range, PARTNER_CANDIDATES);
  for (const c of candidates) {
    if ((await relationBetween(userId, c.partnerId, db)) !== "friends") continue;
    const person = (await getPublicPeople(db, [c.partnerId])).get(c.partnerId);
    if (!person) continue;
    const name = person.name?.trim() || (person.username ? `@${person.username}` : "");
    if (!name) continue;
    return { name, sessions: c.sessions };
  }
  return null;
}

/** Every number of the member's Wrapped for `year` (calendar dates of the app time zone). */
export async function getWrapped(userId: string, year: number, db: DbExecutor = getDb()): Promise<WrappedData> {
  const range = yearRange(year);
  const date = today();
  const [
    visits,
    training,
    favoriteExercise,
    topMuscleGroup,
    records,
    heaviest,
    weighIns,
    profile,
    bestTrainingStreak,
    skillXp,
    achievementXp,
    player,
    partner,
  ] = await Promise.all([
    visitsOfYear(db, userId, range, date),
    getTrainingTotals(db, userId, range),
    getFavoriteExercise(db, userId, range),
    getTopMuscleGroup(db, userId, range),
    countRecordsIn(db, userId, range),
    getHeaviestLift(db, userId, range),
    getWeighInSpan(db, userId, range),
    getProfileRow(db, userId),
    bestStreakOfYear(db, userId, range),
    getSkillXpIn(db, userId, range),
    getAchievementXpIn(db, userId, range),
    getPlayerLevel(userId, db),
    partnerOfYear(db, userId, range),
  ]);
  return {
    year,
    visits,
    training,
    favoriteExercise,
    topMuscleGroup,
    records: { count: records, heaviest },
    body: weighIns ? { ...weighIns, targetKg: profile?.targetWeightKg ?? null } : null,
    bestTrainingStreak,
    xp: { earned: totalXp(skillXp) + achievementXp + visitXp(visits.total), level: player.level },
    partner,
  };
}
