import { toDateString } from "@/domain/dates";

/**
 * Today's calendar date (`YYYY-MM-DD`). Uses APP_TIMEZONE (e.g. "Europe/Madrid")
 * when set, otherwise the server's local time zone.
 */
export function today(now: Date = new Date()): string {
  const timeZone = process.env.APP_TIMEZONE;
  if (!timeZone) return toDateString(now);
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Time zone for calendar labels (APP_TIMEZONE); undefined = server local time. */
export function appTimeZone(): string | undefined {
  return process.env.APP_TIMEZONE || undefined;
}
