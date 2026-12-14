/**
 * Custom notifications the admins send (promotions, events, notices): what a campaign may say,
 * where it may link, who it goes to and when it may go out. Pure: the server layer
 * (src/server/push/adminCampaigns.ts) supplies the app-time-zone clock and the database.
 *
 * A campaign reaches each person twice: an in-app notification (the bell, for everyone in the
 * audience) and a phone push (kind "promotions") on their subscribed devices. There is no
 * opt-out switch: promotions and events are always on for whoever has notifications on. Privacy: the text is the admin's own, and nothing
 * personal is added to it (no name, member code, QR, DNI or photo).
 */
import { formatDayLabel } from "./dates";
import { districtLabel } from "./gymRankings";
import { isQuietHours, safePushUrl } from "./push";

/** Short enough for a lock screen. */
export const CAMPAIGN_TITLE_MAX = 50;
export const CAMPAIGN_BODY_MAX = 140;
/** Longest custom in-app path. */
export const CAMPAIGN_URL_MAX = 200;
/** Campaigns per app day (scheduled and sent; canceled and expired do not count). */
export const MAX_CAMPAIGNS_PER_DAY = 3;
/** Furthest a campaign can be scheduled. */
export const CAMPAIGN_MAX_DAYS_AHEAD = 30;
/** A scheduled campaign must be at least this far in the future. */
export const CAMPAIGN_MIN_LEAD_MINUTES = 5;
/**
 * Scheduled campaigns go out between these times (app time zone). Quiet hours start at 21:00;
 * the last slot leaves the 5-minute scheduler room to send it before then.
 */
export const CAMPAIGN_FIRST_TIME = "07:00";
export const CAMPAIGN_LAST_TIME = "20:30";

/** Where tapping the notification leads: the app's main sections, or a custom app path. */
export const CAMPAIGN_DESTINATIONS = [
  { key: "hoy", label: "Hoy", path: "/" },
  { key: "juntos", label: "Juntos", path: "/juntos" },
  { key: "rutina", label: "Rutina", path: "/rutina" },
  { key: "membresia", label: "Membresía", path: "/membresia" },
] as const;

/** Who a campaign goes to. `district` is a branch district as TNT gives it ("San Miguel"). */
export type CampaignAudience =
  | { scope: "all"; excludeTrainers: boolean }
  | { scope: "district"; district: string; excludeTrainers: boolean };

/** The audience from untrusted input (a form, a server action argument), or null. */
export function parseCampaignAudience(value: unknown): CampaignAudience | null {
  if (!value || typeof value !== "object") return null;
  const v = value as { scope?: unknown; district?: unknown; excludeTrainers?: unknown };
  const excludeTrainers = v.excludeTrainers === true;
  if (v.scope === "all") return { scope: "all", excludeTrainers };
  if (v.scope === "district" && typeof v.district === "string") {
    const district = v.district.replace(/\s+/g, " ").trim();
    if (!district || district.length > 80) return null;
    return { scope: "district", district, excludeTrainers };
  }
  return null;
}

/** "Todos los socios", "Socios de San Miguel", "… sin entrenadores". */
export function describeCampaignAudience(audience: CampaignAudience): string {
  const base = audience.scope === "all" ? "Todos los socios" : `Socios de ${districtLabel(audience.district) ?? audience.district}`;
  return audience.excludeTrainers ? `${base}, sin entrenadores` : base;
}

/** A campaign as the admin writes it. `url` empty → Hoy ("/"). */
export interface CampaignDraft {
  title: string;
  body: string;
  url?: string | null;
}

const flat = (text: unknown) => (typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "");

/** The draft trimmed (single spaces) with its link defaulted to "/". */
export function normalizeCampaignDraft(draft: CampaignDraft): { title: string; body: string; url: string } {
  return { title: flat(draft.title), body: flat(draft.body), url: flat(draft.url) || "/" };
}

/** Why the draft cannot be sent (Spanish, for the form), or null when it is valid. */
export function campaignDraftError(draft: CampaignDraft): string | null {
  const { title, body, url } = normalizeCampaignDraft(draft);
  if (!title) return "Escribe un título.";
  if (title.length > CAMPAIGN_TITLE_MAX) return `El título puede tener hasta ${CAMPAIGN_TITLE_MAX} caracteres.`;
  if (!body) return "Escribe el mensaje.";
  if (body.length > CAMPAIGN_BODY_MAX) return `El mensaje puede tener hasta ${CAMPAIGN_BODY_MAX} caracteres.`;
  if (url.length > CAMPAIGN_URL_MAX || safePushUrl(url) !== url || url.startsWith("/api")) {
    return "El enlace debe ser una sección de la app (empieza con /).";
  }
  return null;
}

/** A wall-clock moment in the app time zone. */
export interface LocalDateTime {
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:MM` */
  time: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Minutes since the epoch of a wall-clock moment (naive: same zone on both sides). */
function localMinutes({ date, time }: LocalDateTime): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  return Date.UTC(y, m - 1, d, h, mi) / 60_000;
}

function isRealDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
}

/** Whether a scheduled campaign may go out at `time` (outside the quiet hours, with room for the scheduler). */
export function isCampaignTimeAllowed(time: string): boolean {
  return TIME_RE.test(time) && time >= CAMPAIGN_FIRST_TIME && time <= CAMPAIGN_LAST_TIME;
}

export const QUIET_HOURS_HINT = "De 21:00 a 07:00 no se envían notificaciones.";

/** Why a campaign cannot be scheduled for `at` when it is `now` (both app time zone), or null. */
export function campaignScheduleError(at: LocalDateTime, now: LocalDateTime): string | null {
  if (!isRealDate(at.date) || !TIME_RE.test(at.time)) return "Elige una fecha y una hora.";
  if (!isCampaignTimeAllowed(at.time)) {
    return `${QUIET_HOURS_HINT} Elige una hora entre las ${CAMPAIGN_FIRST_TIME} y las ${CAMPAIGN_LAST_TIME}.`;
  }
  const lead = localMinutes(at) - localMinutes(now);
  if (lead < CAMPAIGN_MIN_LEAD_MINUTES) return `Elige un momento futuro (al menos en ${CAMPAIGN_MIN_LEAD_MINUTES} minutos).`;
  if (lead > CAMPAIGN_MAX_DAYS_AHEAD * 24 * 60) return `Puedes programarla hasta con ${CAMPAIGN_MAX_DAYS_AHEAD} días de anticipación.`;
  return null;
}

/** Why "Enviar ahora" is not possible at `time` (app time zone), or null. */
export function sendNowError(time: string): string | null {
  return isQuietHours(time) ? `${QUIET_HOURS_HINT} Prográmala para las ${CAMPAIGN_FIRST_TIME} o más tarde.` : null;
}

export const DAILY_LIMIT_ERROR = `Ese día ya tiene ${MAX_CAMPAIGNS_PER_DAY} notificaciones. El máximo es ${MAX_CAMPAIGNS_PER_DAY} por día para no saturar a los socios.`;

export type CampaignStatus = "scheduled" | "sending" | "sent" | "canceled" | "expired";

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  scheduled: "Programada",
  sending: "Enviando",
  sent: "Enviada",
  canceled: "Cancelada",
  expired: "No se envió",
};

/** "hoy a las 10:00", "mañana a las 18:30", "20 dic a las 09:00". */
export function formatCampaignMoment(at: LocalDateTime, today: string): string {
  const days = Math.round((localMinutes({ date: at.date, time: "00:00" }) - localMinutes({ date: today, time: "00:00" })) / (24 * 60));
  const day = days === 0 ? "hoy" : days === 1 ? "mañana" : days === -1 ? "ayer" : formatDayLabel(at.date, "short");
  return `${day} a las ${at.time}`;
}
