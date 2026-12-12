/**
 * Cost control for the AI coach (the owner pays for every call): the coach entitlement
 * (users.coach_access, domain/coachEntitlement.ts) can turn it off per user, and
 * non-admins get COACH_DAILY_LIMIT messages per day (app time zone). Admins are unlimited.
 */
import { coachDailyLimit } from "@/lib/auth";
import { today } from "../clock";
import { coachEntitled, type AppUser } from "../users/service";
import { getUserMessageTimesSince } from "./chatRepository";

export const COACH_OFF_FOR_USER_MESSAGE =
  "El coach con IA está desactivado para tu cuenta. Puedes seguir registrando entrenamientos y viendo tus recomendaciones desde la app.";

export function coachLimitMessage(limit: number): string {
  return `Has llegado al límite de ${limit} mensajes diarios con el coach. Mañana podrás seguir hablando con él; mientras tanto, la app sigue funcionando con normalidad.`;
}

export type CoachAccess = { allowed: true; remaining: number | null } | { allowed: false; reason: "disabled" | "limit"; message: string };

/** Whether `user` may send one more message to the coach right now. */
export async function checkCoachAccess(user: AppUser, now: Date = new Date()): Promise<CoachAccess> {
  if (user.isAdmin) return { allowed: true, remaining: null };
  if (!coachEntitled(user)) return { allowed: false, reason: "disabled", message: COACH_OFF_FOR_USER_MESSAGE };
  const limit = coachDailyLimit();
  // "Today" follows APP_TIMEZONE, so read a 2-day window and keep today's messages.
  const recent = await getUserMessageTimesSince(user.id, new Date(now.getTime() - 48 * 3600 * 1000));
  const date = today(now);
  const used = recent.filter((at) => today(at) === date).length;
  if (used >= limit) return { allowed: false, reason: "limit", message: coachLimitMessage(limit) };
  return { allowed: true, remaining: limit - used };
}
