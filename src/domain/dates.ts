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
