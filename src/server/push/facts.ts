/**
 * What the push scheduler needs to know about a batch of people, read in a fixed number of
 * queries per batch (no per-person loop), and only for the reminders that are due for them:
 * today's routine day, whether they trained, their training streak and this week's gym visits.
 * Feeds domain/pushSchedule.ts planScheduledPushes.
 */
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { attendanceGoals, gymVisits, routinePeriods, routines, workouts, type RoutineRow } from "@/db/schema";
import { defaultWeeklyGoal, goalForWeek, weekOf } from "@/domain/attendance";
import { isoDayOfWeek } from "@/domain/dates";
import type { PushPreferences, ScheduledPushKind } from "@/domain/push";
import { sentKey, scheduledDedupeKey, type LocalClock, type ScheduleFacts } from "@/domain/pushSchedule";
import { trainingStreak, type PastSchedule } from "@/domain/streak";
import { countVisitDaysForUsers } from "../attendance/repository";
import { today } from "../clock";
import { getActiveRoutineRows, routineStartedOn } from "../routines/repository";
import { getTntGateway } from "../tnt/gateway";
import { listLinkedUserIds } from "../tnt/links";
import { getTrainedDatesForUsers } from "../workouts/repository";
import { scheduledCountsOn, sentKeysSince } from "./repository";

export interface DuePerson {
  userId: string;
  prefs: PushPreferences;
  due: ScheduledPushKind[];
}

/** Dedupe keys are at most a week old: the log is read this far back. */
const SENT_LOOKBACK_DAYS = 8;

/** Earlier active periods of each person's routines (same rules as routines/repository getPastRoutinePeriods). */
async function pastSchedulesOf(db: DbExecutor, userIds: string[]): Promise<Map<string, PastSchedule[]>> {
  const result = new Map<string, PastSchedule[]>();
  if (!userIds.length) return result;
  const [rows, earlier] = await Promise.all([
    db
      .select({ userId: routines.userId, days: routines.days, activatedAt: routines.activatedAt, createdAt: routines.createdAt, deactivatedAt: routines.deactivatedAt })
      .from(routines)
      .where(and(inArray(routines.userId, userIds), eq(routines.active, false), isNotNull(routines.deactivatedAt))),
    db
      .select({ userId: routinePeriods.userId, days: routinePeriods.days, activatedAt: routinePeriods.activatedAt, deactivatedAt: routinePeriods.deactivatedAt })
      .from(routinePeriods)
      .where(inArray(routinePeriods.userId, userIds)),
  ]);
  const add = (userId: string, period: PastSchedule) => {
    if (period.from >= period.until) return;
    const list = result.get(userId);
    if (list) list.push(period);
    else result.set(userId, [period]);
  };
  for (const r of rows) add(r.userId, { days: r.days.map((d) => d.dayOfWeek), from: routineStartedOn(r), until: today(r.deactivatedAt!) });
  for (const p of earlier) add(p.userId, { days: p.days.map((d) => d.dayOfWeek), from: today(p.activatedAt), until: today(p.deactivatedAt) });
  return result;
}

/** Current training streak of each person (same walk as gamification getTrainingStreak). */
async function streaksOf(db: DbExecutor, active: Map<string, RoutineRow>, userIds: string[], date: string): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  const ids = userIds.filter((id) => active.has(id) && routineStartedOn(active.get(id)!) <= date);
  if (!ids.length) return result;
  const past = await pastSchedulesOf(db, ids);
  const inputs = ids.map((id) => {
    const routine = active.get(id)!;
    const startedOn = routineStartedOn(routine);
    const previous = (past.get(id) ?? []).filter((p) => p.from <= startedOn);
    const oldest = previous.reduce((min, p) => (p.from < min ? p.from : min), startedOn);
    return { id, routine, startedOn, previous, oldest };
  });
  const oldest = inputs.reduce((min, i) => (i.oldest < min ? i.oldest : min), date);
  const trained = await getTrainedDatesForUsers(db, ids, oldest, date);
  for (const i of inputs) {
    result.set(
      i.id,
      trainingStreak({
        scheduledDays: i.routine.days.map((d) => d.dayOfWeek),
        trainedDates: (trained.get(i.id) ?? []).filter((d) => d >= i.oldest),
        today: date,
        routineStartedOn: i.startedOn,
        previous: i.previous,
      }),
    );
  }
  return result;
}

/** People of `ids` with a workout on `date`. */
async function trainedOn(db: DbExecutor, ids: string[], date: string): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db
    .selectDistinct({ userId: workouts.userId })
    .from(workouts)
    .where(and(inArray(workouts.userId, ids), eq(workouts.performedOn, date)));
  return new Set(rows.map((r) => r.userId));
}

/** This week's goal, visits and today's visit of the TNT-linked people of `ids`. */
async function weeklyOf(
  db: DbExecutor,
  ids: string[],
  active: Map<string, RoutineRow>,
  date: string,
): Promise<Map<string, NonNullable<ScheduleFacts["weekly"]>>> {
  const result = new Map<string, NonNullable<ScheduleFacts["weekly"]>>();
  if (!ids.length || getTntGateway().kind === "disabled") return result;
  const linked = [...(await listLinkedUserIds(ids, db))];
  if (!linked.length) return result;
  const week = weekOf(date);
  const [goalRows, visits, todayRows] = await Promise.all([
    db
      .select({ userId: attendanceGoals.userId, weeklyGoal: attendanceGoals.weeklyGoal, effectiveWeek: attendanceGoals.effectiveWeek })
      .from(attendanceGoals)
      .where(inArray(attendanceGoals.userId, linked)),
    countVisitDaysForUsers(db, linked, week, date),
    db
      .select({ userId: gymVisits.userId })
      .from(gymVisits)
      .where(and(inArray(gymVisits.userId, linked), eq(gymVisits.visitDate, date))),
  ]);
  const goals = new Map<string, Array<{ weeklyGoal: number; effectiveWeek: string }>>();
  for (const g of goalRows) {
    const list = goals.get(g.userId);
    if (list) list.push(g);
    else goals.set(g.userId, [g]);
  }
  const visitedToday = new Set(todayRows.map((r) => r.userId));
  for (const id of linked) {
    const own = goals.get(id);
    const goal = own?.length ? goalForWeek(own, week) : defaultWeeklyGoal(active.get(id)?.days.length ?? null);
    result.set(id, { goal, visits: visits.get(id) ?? 0, visitedToday: visitedToday.has(id) });
  }
  return result;
}

/** The facts of each person in `people` for their due reminders, in a fixed number of queries. */
export async function loadScheduleFacts(
  db: DbExecutor,
  clock: LocalClock,
  people: readonly DuePerson[],
  now: Date,
): Promise<ScheduleFacts[]> {
  const ids = people.map((p) => p.userId);
  const needs = (kind: ScheduledPushKind) => people.filter((p) => p.due.includes(kind)).map((p) => p.userId);
  const [sent, counts] = await Promise.all([
    sentKeysSince(db, ids, new Date(now.getTime() - SENT_LOOKBACK_DAYS * 86_400_000)),
    scheduledCountsOn(db, ids, clock.date),
  ]);
  const notSent = (kind: ScheduledPushKind) =>
    needs(kind).filter((id) => !sent.get(id)?.has(sentKey(kind, scheduledDedupeKey(kind, clock.date))));

  const routineIds = [...new Set([...notSent("training_reminder"), ...notSent("streak_risk"), ...notSent("weekly_goal")])];
  const active = routineIds.length ? await getActiveRoutineRows(db, routineIds) : new Map<string, RoutineRow>();
  const isoDay = isoDayOfWeek(clock.date);
  const todayDay = (id: string) => {
    const routine = active.get(id);
    const day = routine?.days.find((d) => d.dayOfWeek === isoDay);
    return routine && day && day.exercises.length ? { routine, day } : null;
  };
  const planIds = [...new Set([...notSent("training_reminder"), ...notSent("streak_risk")])].filter((id) => todayDay(id));
  const trained = await trainedOn(db, planIds, clock.date);
  const streakIds = notSent("streak_risk").filter((id) => todayDay(id) && !trained.has(id));
  const [streaks, weekly] = await Promise.all([
    streaksOf(db, active, streakIds, clock.date),
    weeklyOf(db, notSent("weekly_goal"), active, clock.date),
  ]);

  const facts = people.map((p): ScheduleFacts => {
    const plan = todayDay(p.userId);
    return {
      userId: p.userId,
      prefs: p.prefs,
      todayPlan: plan ? { dayTitle: plan.day.title, exerciseCount: plan.day.exercises.length, routineName: plan.routine.name } : null,
      trainedToday: trained.has(p.userId),
      streak: streaks.get(p.userId) ?? 0,
      weekly: weekly.get(p.userId) ?? null,
      sentKeys: sent.get(p.userId) ?? new Set(),
      sentTodayCount: counts.get(p.userId) ?? 0,
    };
  });
  return facts;
}
