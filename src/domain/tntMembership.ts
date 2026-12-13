/**
 * TNT membership as the app shows it. Pure, no DB. The app NEVER decides whether a
 * membership is valid: the status always comes from TNT and is only translated into
 * friendly Spanish here (unknown values are shown as TNT sent them).
 */
import { addDays } from "./dates";
import type { TntPhotoInfo } from "./tntPhoto";

export interface TntMembershipPeriod {
  planName: string;
  status: string;
  startDate: string;
  endDate: string;
  accessScope: string;
  gymNames: string[];
}

export interface TntFreeze {
  active: boolean;
  startsOn: string | null;
  resumeOn: string | null;
  daysLeftThisMembership: number | null;
}

/** TNT's member summary without the access QR (the part the server may cache). */
export interface TntMembershipSnapshot {
  member: { id: string; code: string; displayName: string; status: string };
  homeGym: { id: string; name: string; address: string | null; district: string | null } | null;
  membership: {
    /**
     * TNT's verdict on app access (frozen counts as current). Optional only because
     * caches written before the contract had it may lack it: such a cache is never
     * trusted for the access gate (see domain/membershipGate.ts).
     */
    isCurrent?: boolean;
    /** `none` | `suspended` | `member_inactive` | `not_started` | `expired` | `pending_payment` | `no_membership`. */
    blockReason?: string;
    current: TntMembershipPeriod | null;
    scheduled: TntMembershipPeriod | null;
  };
  freeze: TntFreeze | null;
  /**
   * TNT's status of the member's own photo (never the photo itself). Absent: this TNT does
   * not report it yet; null: TNT gave no status. Shown only to the member, on Perfil.
   */
  photo?: TntPhotoInfo | null;
}

export type StatusTone = "success" | "warning" | "danger" | "neutral";

const STATUS_LABELS: Record<string, { label: string; tone: StatusTone }> = {
  active: { label: "Activa", tone: "success" },
  activa: { label: "Activa", tone: "success" },
  current: { label: "Vigente", tone: "success" },
  vigente: { label: "Vigente", tone: "success" },
  frozen: { label: "Congelada", tone: "warning" },
  congelada: { label: "Congelada", tone: "warning" },
  paused: { label: "En pausa", tone: "warning" },
  pending: { label: "Pendiente", tone: "warning" },
  scheduled: { label: "Programada", tone: "neutral" },
  not_started: { label: "Por empezar", tone: "neutral" },
  pending_payment: { label: "Pago pendiente", tone: "warning" },
  prospect: { label: "Prospecto", tone: "neutral" },
  programada: { label: "Programada", tone: "neutral" },
  expired: { label: "Vencida", tone: "danger" },
  vencida: { label: "Vencida", tone: "danger" },
  inactive: { label: "Inactiva", tone: "danger" },
  inactiva: { label: "Inactiva", tone: "danger" },
  suspended: { label: "Suspendida", tone: "danger" },
  cancelled: { label: "Cancelada", tone: "danger" },
  canceled: { label: "Cancelada", tone: "danger" },
};

/** Friendly Spanish label for a TNT status; unknown values are shown as sent ("en_revision" → "En revision"). */
export function membershipStatusLabel(status: string | null | undefined): { label: string; tone: StatusTone } {
  const key = (status ?? "").trim().toLowerCase();
  if (!key) return { label: "Sin estado", tone: "neutral" };
  const known = STATUS_LABELS[key];
  if (known) return known;
  const text = key.replace(/[_-]+/g, " ");
  return { label: text.charAt(0).toUpperCase() + text.slice(1), tone: "neutral" };
}

const SCOPE_LABELS: Record<string, string> = {
  home_gym: "Solo tu sede",
  home: "Solo tu sede",
  single_gym: "Solo tu sede",
  single: "Solo tu sede",
  selected_gyms: "Sedes seleccionadas",
  multi_gym: "Varias sedes",
  all_gyms: "Todas las sedes",
  all: "Todas las sedes",
  network: "Todas las sedes",
};

export function accessScopeLabel(scope: string | null | undefined): string {
  const key = (scope ?? "").trim().toLowerCase();
  if (!key) return "—";
  return SCOPE_LABELS[key] ?? membershipStatusLabel(key).label;
}

/** `YYYY-MM-DD` of a TNT date or datetime, or null when it is not a date. */
export function toCalendarDate(value: string | null | undefined): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value ?? "");
  return match ? match[1]! : null;
}

/** "12 ene 2027" (Spanish short date) of a TNT date; the raw value when it is not a date. */
export function formatTntDate(value: string | null | undefined): string {
  const date = toCalendarDate(value);
  if (!date) return value ?? "—";
  const [y, m, d] = date.split("-").map(Number);
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return `${d} ${months[(m ?? 1) - 1]} ${y}`;
}

/**
 * Calendar days from `today` until TNT's end date (0 on the last day). Display only:
 * it never changes the status TNT reports. Null when the end date is unknown or past.
 */
export function daysUntil(endDate: string | null | undefined, today: string): number | null {
  const end = toCalendarDate(endDate);
  if (!end || end < today) return null;
  let days = 0;
  let cursor = today;
  // Memberships last months, not decades: cap the walk.
  while (cursor < end && days < 3700) {
    cursor = addDays(cursor, 1);
    days += 1;
  }
  return days;
}

export function daysLeftLabel(days: number | null): string | null {
  if (days === null) return null;
  if (days === 0) return "Último día";
  return days === 1 ? "Queda 1 día" : `Quedan ${days} días`;
}

/** Friendly freeze line, or null when there is no freeze information. */
export function freezeLabel(freeze: TntFreeze | null): string | null {
  if (!freeze) return null;
  if (freeze.active) {
    return freeze.resumeOn ? `Congelada hasta el ${formatTntDate(freeze.resumeOn)}` : "Congelada";
  }
  if (freeze.startsOn) return `Congelamiento programado desde el ${formatTntDate(freeze.startsOn)}`;
  return null;
}

export function freezeDaysLabel(freeze: TntFreeze | null): string | null {
  if (!freeze || freeze.daysLeftThisMembership === null) return null;
  const n = freeze.daysLeftThisMembership;
  return n === 1 ? "Te queda 1 día de congelamiento" : `Te quedan ${n} días de congelamiento`;
}

/** Whether a cached summary is still fresh (TTL in minutes, default 12). */
export function isSnapshotFresh(fetchedAt: Date, now: Date, ttlMinutes = 12): boolean {
  return now.getTime() - fetchedAt.getTime() < ttlMinutes * 60_000;
}
