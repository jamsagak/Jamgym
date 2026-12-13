import { addDays, DAY_NAMES_ES, isoDayOfWeek } from "./dates";

/**
 * Status of one day of the weekly routine calendar. Pure: the caller supplies
 * how many of the day's exercises were logged on that date.
 */
export type WeekDayStatus = "rest" | "done" | "partial" | "today" | "missed" | "upcoming" | "inactive";

export function weekDayStatus(input: {
  date: string;
  today: string;
  plannedExercises: number;
  loggedExercises: number;
  /** Date the routine was created: earlier days were not part of it, so they are never "missed". */
  routineStartedOn?: string;
}): WeekDayStatus {
  const { date, today, plannedExercises, loggedExercises, routineStartedOn } = input;
  if (plannedExercises === 0) return "rest";
  if (loggedExercises >= plannedExercises) return "done";
  if (loggedExercises > 0) return "partial";
  if (date === today) return "today";
  if (routineStartedOn && date < routineStartedOn) return "inactive";
  return date < today ? "missed" : "upcoming";
}

/** First date on or after `from` whose ISO weekday is scheduled; null without scheduled days. */
export function nextScheduledDate(scheduledDays: readonly number[], from: string): string | null {
  const days = new Set(scheduledDays);
  for (let i = 0; i < 7; i++) {
    const date = addDays(from, i);
    if (days.has(isoDayOfWeek(date))) return date;
  }
  return null;
}

/**
 * The routine's first training day when it has not arrived yet (the routine was created after
 * this week's training days, e.g. on Saturday with a Monday–Friday plan); null once it started
 * or without scheduled days.
 */
export function planStartDate(input: { scheduledDays: readonly number[]; routineStartedOn: string; today: string }): string | null {
  const first = nextScheduledDate(input.scheduledDays, input.routineStartedOn);
  return first && first > input.today ? first : null;
}

/** "hoy", "mañana" or "el lunes" for a date in the coming week. */
export function startDayPhrase(date: string, today: string): string {
  if (date <= today) return "hoy";
  if (date === addDays(today, 1)) return "mañana";
  return `el ${DAY_NAMES_ES[isoDayOfWeek(date)]!.toLowerCase()}`;
}
