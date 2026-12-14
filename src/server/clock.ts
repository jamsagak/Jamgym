/**
 * The gym's time zone when APP_TIMEZONE is not set. Production runs in a UTC container, so
 * falling back to the server's zone made "today" flip to tomorrow at 19:00 in Lima.
 */
export const DEFAULT_APP_TIMEZONE = "America/Lima";

/** Today's calendar date (`YYYY-MM-DD`) in the app time zone (APP_TIMEZONE or Lima). */
export function today(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: appTimeZone(), year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Time zone for calendar labels: APP_TIMEZONE, or the gym's zone (America/Lima). */
export function appTimeZone(): string {
  return process.env.APP_TIMEZONE || DEFAULT_APP_TIMEZONE;
}

/** Current wall-clock time (`HH:MM`, 24 h) in the app time zone (same zone as `today()`). */
export function nowTime(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: appTimeZone(),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

/** IANA name of the app time zone, for SQL (`AT TIME ZONE`). */
export function appTimeZoneName(): string {
  return appTimeZone();
}

/** The UTC offset (ms) of `timeZone` at the instant `at` (local wall clock minus UTC). */
function zoneOffsetMs(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - (at - (at % 1000));
}

/**
 * The instant of a wall-clock `date` (`YYYY-MM-DD`) and `time` (`HH:MM`) in the app time zone
 * (like `today()` / `nowTime()`): the inverse of those two.
 */
export function instantAt(date: string, time: string, timeZone: string = appTimeZoneName()): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const naive = Date.UTC(y, m - 1, d, h, mi);
  // Two passes settle the offset around a DST change.
  const first = naive - zoneOffsetMs(naive, timeZone);
  return new Date(naive - zoneOffsetMs(first, timeZone));
}
