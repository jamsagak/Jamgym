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
