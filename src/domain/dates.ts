/**
 * Calendar helpers working on plain `YYYY-MM-DD` strings (no time zones involved).
 */

const DAY_MS = 86_400_000;

function parse(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function format(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Local calendar date of `now` as `YYYY-MM-DD`. */
export function toDateString(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** ISO day of week: 1 = Monday … 7 = Sunday. */
export function isoDayOfWeek(date: string): number {
  const day = parse(date).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Monday and Sunday of the ISO week containing `date`. */
export function isoWeekRange(date: string): { start: string; end: string } {
  const d = parse(date);
  const start = new Date(d.getTime() - (isoDayOfWeek(date) - 1) * DAY_MS);
  const end = new Date(start.getTime() + 6 * DAY_MS);
  return { start: format(start), end: format(end) };
}

/** First and last day of the calendar month containing `date`. */
export function monthRange(date: string): { start: string; end: string } {
  const [y, m] = date.split("-").map(Number);
  const year = y ?? 1970;
  const month = m ?? 1;
  // Day 0 of the next month is the last day of this one (UTC: no DST surprises).
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(last).padStart(2, "0")}` };
}

/** `date` shifted by `days` (negative goes back). */
export function addDays(date: string, days: number): string {
  return format(new Date(parse(date).getTime() + days * DAY_MS));
}

/** ISO week key, e.g. `2026-W49`. */
export function isoWeekKey(date: string): string {
  const d = parse(date);
  // Thursday of the current week decides the ISO year.
  const thursday = new Date(d.getTime() + (4 - isoDayOfWeek(date)) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.floor((thursday.getTime() - jan1) / DAY_MS / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export const DAY_NAMES_ES = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"] as const;

/** "2026-12-07" → "7/12/2026" (the short date shown in lists). */
export function formatShortDate(date: string): string {
  const [y, m, d] = date.split("-");
  return `${Number(d)}/${Number(m)}/${y}`;
}

const DAY_LABEL_FORMATS = {
  header: { weekday: "long", day: "numeric", month: "short" },
  short: { day: "numeric", month: "short" },
  weekday: { weekday: "short" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

/** Spanish month/weekday abbreviations without the trailing dot ("dic.", "sáb." → "dic", "sáb"). */
function stripDots(text: string): string {
  return text.replace(/\./g, "");
}

/**
 * A `YYYY-MM-DD` day for people (Spanish, lowercase; capitalize in the UI when it starts a line):
 * header → "sábado 12 dic", short → "12 dic", weekday → "sáb".
 */
export function formatDayLabel(isoDay: string, style: keyof typeof DAY_LABEL_FORMATS): string {
  const date = new Date(`${isoDay}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", ...DAY_LABEL_FORMATS[style] }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => stripDots(parts.find((p) => p.type === type)?.value ?? "");
  if (style === "weekday") return get("weekday");
  const dayMonth = `${get("day")} ${get("month")}`;
  return style === "header" ? `${get("weekday")} ${dayMonth}` : dayMonth;
}

/** Calendar date of `date` in `timeZone` (IANA, e.g. "America/Lima"); undefined = local time zone. */
function zonedDateString(date: Date, timeZone?: string): string {
  if (!timeZone) return toDateString(date);
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/**
 * Relative time for activity feeds: "ahora", "hace 5 min", "hace 2 h", "ayer", otherwise "12 dic".
 * "Today"/"ayer" are calendar days in `timeZone` (pass the app time zone, as `today()` uses);
 * without it, the process's local time zone.
 */
export function formatRelative(date: Date, now: Date, timeZone?: string): string {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const day = zonedDateString(date, timeZone);
  const nowDay = zonedDateString(now, timeZone);
  if (day === nowDay) return `hace ${Math.floor(minutes / 60)} h`;
  if (day === addDays(nowDay, -1)) return "ayer";
  return formatDayLabel(day, "short");
}
