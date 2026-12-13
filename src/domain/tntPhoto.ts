/**
 * The member's own TNT photo status as Perfil shows it. Pure, no DB. TNT decides the
 * status (its photo-requirement rule: valid 6 months, grace while exempt, missing without
 * a photo); the app only words it. The photo itself is identity data that only the member
 * sees: it is never stored, logged, or shown to friends, trainers or the coach.
 */
import { formatAchievementDate } from "./achievementLog";
import type { StatusTone } from "./tntMembership";

export const TNT_PHOTO_STATUSES = ["current", "expired", "missing", "grace"] as const;
export type TntPhotoStatus = (typeof TNT_PHOTO_STATUSES)[number];

/** `photo` of TNT's member summary (contract: members/:id/summary). */
export interface TntPhotoInfo {
  status: TntPhotoStatus;
  /** photo_updated_at + 6 months (ISO-8601) when there is a photo. */
  expiresAt: string | null;
  /** End of the exemption (ISO-8601) while in grace. */
  graceUntil: string | null;
}

/** "12 dic 2026" in the app time zone, or null for a missing or unreadable instant. */
function shortDate(iso: string | null, timeZone?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : formatAchievementDate(date, timeZone);
}

/** The status sentence under "Tu foto de socio". */
export function memberPhotoLine(photo: TntPhotoInfo, timeZone?: string): { text: string; tone: StatusTone } {
  switch (photo.status) {
    case "current": {
      const until = shortDate(photo.expiresAt, timeZone);
      return { text: until ? `Vigente hasta el ${until}` : "Vigente", tone: "success" };
    }
    case "expired": {
      const on = shortDate(photo.expiresAt, timeZone);
      return {
        text: `${on ? `Venció el ${on}` : "Tu foto venció"}. Actualízala en recepción para poder ingresar.`,
        tone: "danger",
      };
    }
    case "grace": {
      const until = shortDate(photo.graceUntil, timeZone);
      return {
        text: until ? `Tienes plazo hasta el ${until} para actualizarla en recepción.` : "Tienes un plazo para actualizarla en recepción.",
        tone: "warning",
      };
    }
    case "missing":
      return { text: "Aún no tienes foto en TNT. Pídela en recepción para poder ingresar.", tone: "warning" };
  }
}

/** Whether TNT has photo bytes to show (a missing photo has none). */
export const hasPhotoBytes = (photo: TntPhotoInfo): boolean => photo.status !== "missing";
