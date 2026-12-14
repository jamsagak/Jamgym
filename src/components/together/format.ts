/**
 * Display helpers for "Entrenar juntos". `today` always comes from the server (clock.today()):
 * the client never decides what "today" is.
 */
import { addDays, formatDayLabel, isoDayOfWeek } from "@/domain/dates";
import type { PublicPerson } from "@/server/together/people";

const SHORT_DAY_NAMES = ["", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

/** "Hoy", "Mañana", "Ayer" or "Lun 15/12". */
export function dayLabel(date: string, today: string): string {
  if (date === today) return "Hoy";
  if (date === addDays(today, 1)) return "Mañana";
  if (date === addDays(today, -1)) return "Ayer";
  const [, month, day] = date.split("-");
  return `${SHORT_DAY_NAMES[isoDayOfWeek(date)]} ${Number(day)}/${Number(month)}`;
}

/** "Hoy · 18:00". */
export function sessionLabel(date: string, time: string, today: string): string {
  return `${dayLabel(date, today)} · ${time}`;
}

/** Display name, falling back to "@usuario". */
export function personLabel(person: Pick<PublicPerson, "name" | "username">): string {
  return person.name || `@${person.username}`;
}

/** First name for tight spots (the ranking podium), falling back to "@usuario". */
export function shortPersonLabel(person: Pick<PublicPerson, "name" | "username">): string {
  return person.name?.trim().split(/\s+/)[0] || `@${person.username}`;
}

/**
 * Dates of a ranking period: "1 – 7 dic" for a week ("29 dic – 4 ene" across months),
 * "Diciembre 2026" for a month.
 */
export function rankingPeriodLabel(period: "semana" | "mes", start: string, end: string): string {
  if (period === "mes") {
    const month = new Intl.DateTimeFormat("es-ES", { month: "long", timeZone: "UTC" }).format(new Date(`${start}T00:00:00Z`));
    return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${start.slice(0, 4)}`;
  }
  const from = start.slice(5, 7) === end.slice(5, 7) ? String(Number(start.slice(8))) : formatDayLabel(start, "short");
  return `${from} – ${formatDayLabel(end, "short")}`;
}
