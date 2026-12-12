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

/**
 * Current wall-clock time (`HH:MM`, 24 h) in APP_TIMEZONE, or the server's local time
 * zone when it is not set (same fallback as `today()`).
 */
export function nowTime(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: appTimeZone(),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

/** IANA name of the app time zone, for SQL (`AT TIME ZONE`): APP_TIMEZONE or the server's zone. */
export function appTimeZoneName(): string {
  return appTimeZone() ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}
