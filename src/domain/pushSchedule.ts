/**
 * When the automatic reminders are due and what they say. Pure: the scheduler
 * (src/server/push/scheduler.ts) passes the app-time-zone clock (America/Lima, no daylight
 * saving), each person's preferences and the facts it read, plus what was already pushed.
 *
 * Rules (all in the app time zone, never during the quiet hours 21:00–07:00):
 * - training_reminder: at the person's morning time, on a day their active routine schedules,
 *   unless they already trained today. "Hoy te toca {día}" · "{n} ejercicios · {rutina}".
 * - streak_risk: at 19:00 on a scheduled day not trained yet, when the training streak is 3+.
 * - weekly_goal: Thursday 18:00, TNT-linked members whose visits this week are below their goal
 *   and the goal can still be reached in the days left.
 * - motivation: once a week at 10:00 on a weekday derived from the person's id, only on a day
 *   nothing else was pushed.
 * Each one has a window after its time (ticks every few minutes and a restart may skip one), a
 * dedupe key (the day or the ISO week) so it is sent once, and they share the daily
 * cap of MAX_SCHEDULED_PUSHES_PER_DAY.
 */
import { isoDayOfWeek, isoWeekRange } from "./dates";
import { motivationPhrase, stableHash } from "./motivation";
import {
  allowsKind,
  isQuietHours,
  MAX_SCHEDULED_PUSHES_PER_DAY,
  plural,
  type PushMessage,
  type PushPreferences,
  type ScheduledPushKind,
} from "./push";

/** The app-time-zone wall clock: `YYYY-MM-DD` and `HH:MM` (24 h). */
export interface LocalClock {
  date: string;
  time: string;
}

export const STREAK_RISK_TIME = "19:00";
export const STREAK_RISK_MIN = 3;
export const WEEKLY_GOAL_DAY = 4; // Thursday
export const WEEKLY_GOAL_TIME = "18:00";
export const MOTIVATION_TIME = "10:00";

/** Minutes each reminder stays due after its time (never past the quiet hours). */
export const PUSH_WINDOW_MINUTES: Record<ScheduledPushKind, number> = {
  training_reminder: 60,
  streak_risk: 90,
  weekly_goal: 60,
  motivation: 120,
};

const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

/** Whether `time` is in `[start, start + minutes)` (same day) and outside the quiet hours. */
export function inWindow(time: string, start: string, minutes: number): boolean {
  if (isQuietHours(time)) return false;
  const now = toMinutes(time);
  const from = toMinutes(start);
  return now >= from && now < from + minutes;
}

/** ISO weekday (1 = Monday … 7 = Sunday) of the person's weekly motivation push. */
export function motivationWeekday(userId: string): number {
  return (stableHash(userId) % 7) + 1;
}

/** The dedupe key of a reminder sent on `date`: the day or its ISO week (Monday). */
export function scheduledDedupeKey(kind: ScheduledPushKind, date: string): string {
  switch (kind) {
    case "training_reminder":
    case "streak_risk":
      return date;
    case "weekly_goal":
    case "motivation":
      return isoWeekRange(date).start;
  }
}

/** `${kind}:${dedupeKey}`: how already-sent pushes are looked up. */
export const sentKey = (kind: string, dedupeKey: string) => `${kind}:${dedupeKey}`;

/**
 * The reminders whose time window is open now for this person (by preference, weekday and
 * time only). The scheduler reads facts just for these.
 */
export function dueSlots(clock: LocalClock, prefs: PushPreferences, userId: string): ScheduledPushKind[] {
  if (isQuietHours(clock.time)) return [];
  const isoDay = isoDayOfWeek(clock.date);
  const due: ScheduledPushKind[] = [];
  const open = (kind: ScheduledPushKind, start: string) => allowsKind(prefs, kind) && inWindow(clock.time, start, PUSH_WINDOW_MINUTES[kind]);
  if (open("training_reminder", prefs.morningTime)) due.push("training_reminder");
  if (open("streak_risk", STREAK_RISK_TIME)) due.push("streak_risk");
  if (isoDay === WEEKLY_GOAL_DAY && open("weekly_goal", WEEKLY_GOAL_TIME)) due.push("weekly_goal");
  if (isoDay === motivationWeekday(userId) && open("motivation", MOTIVATION_TIME)) due.push("motivation");
  return due;
}

/** What the scheduler knows about one person (only the facts of their due reminders are read). */
export interface ScheduleFacts {
  userId: string;
  prefs: PushPreferences;
  /** Today's day of the active routine (null: rest day or no routine). */
  todayPlan?: { dayTitle: string; exerciseCount: number; routineName: string } | null;
  /** A workout is already logged today. */
  trainedToday?: boolean;
  /** Current training streak (domain/streak.ts; today, still pending, not counted). */
  streak?: number;
  /** This ISO week's gym visits (null: not TNT-linked). */
  weekly?: { goal: number; visits: number; visitedToday: boolean } | null;
  /** Already pushed: `${kind}:${dedupeKey}` (see sentKey). */
  sentKeys: ReadonlySet<string>;
  /** Automatic reminders already pushed today (app day). */
  sentTodayCount: number;
}

/** Order in which due reminders take the daily cap. */
const PRIORITY: readonly ScheduledPushKind[] = ["streak_risk", "training_reminder", "weekly_goal", "motivation"];

/** The reminder `kind` for this person now, or null when its condition does not hold. */
function buildReminder(kind: ScheduledPushKind, clock: LocalClock, facts: ScheduleFacts): PushMessage | null {
  const dedupeKey = scheduledDedupeKey(kind, clock.date);
  switch (kind) {
    case "training_reminder": {
      const plan = facts.todayPlan;
      if (!plan || facts.trainedToday) return null;
      return {
        kind,
        dedupeKey,
        title: `Hoy te toca ${plan.dayTitle}`,
        body: `${plural(plan.exerciseCount, "ejercicio", "ejercicios")} · ${plan.routineName}`,
        url: "/",
      };
    }
    case "streak_risk": {
      const streak = facts.streak ?? 0;
      if (!facts.todayPlan || facts.trainedToday || streak < STREAK_RISK_MIN) return null;
      return {
        kind,
        dedupeKey,
        title: `Te falta hoy para mantener tu racha de ${streak}`,
        body: `Llevas ${plural(streak, "entrenamiento", "entrenamientos")} seguidos. Entrena hoy y sigue sumando.`,
        url: "/",
      };
    }
    case "weekly_goal": {
      const weekly = facts.weekly;
      if (!weekly) return null;
      const missing = weekly.goal - weekly.visits;
      // Days left this week, today included unless today's visit is already counted.
      const daysLeft = 8 - isoDayOfWeek(clock.date) - (weekly.visitedToday ? 1 : 0);
      if (missing <= 0 || missing > daysLeft) return null;
      return {
        kind,
        dedupeKey,
        title: `Te ${missing === 1 ? "falta" : "faltan"} ${plural(missing, "visita", "visitas")} para tu meta de la semana`,
        body: `Tu meta: ${plural(weekly.goal, "día", "días")} por semana. Aún estás a tiempo.`,
        url: "/",
      };
    }
    case "motivation":
      // Only on a quiet day: never on top of another reminder.
      if (facts.sentTodayCount > 0) return null;
      return { kind, dedupeKey, title: "Tu motivación de la semana", body: motivationPhrase(facts.userId, dedupeKey), url: "/" };
  }
}

/**
 * The reminders to push to this person now: due by time and preference, their condition holds,
 * not sent before (dedupe key) and within the daily cap (in PRIORITY order).
 */
export function planScheduledPushes(clock: LocalClock, facts: ScheduleFacts): PushMessage[] {
  const due = new Set(dueSlots(clock, facts.prefs, facts.userId));
  let budget = MAX_SCHEDULED_PUSHES_PER_DAY - facts.sentTodayCount;
  const planned: PushMessage[] = [];
  for (const kind of PRIORITY) {
    if (budget <= 0) break;
    if (!due.has(kind)) continue;
    if (facts.sentKeys.has(sentKey(kind, scheduledDedupeKey(kind, clock.date)))) continue;
    const message = buildReminder(kind, clock, { ...facts, sentTodayCount: facts.sentTodayCount + planned.length });
    if (!message) continue;
    planned.push(message);
    budget -= 1;
  }
  return planned;
}
