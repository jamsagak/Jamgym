/**
 * Phone pushes for what another person did (kind "social"): a friend request, an accepted
 * request, an invitation to train, a trainer's routine and a challenge. Pure: the server reads
 * the in-app notification row (src/server/push/events.ts) and passes only what the text needs.
 *
 * Privacy: only the other person's display name (the trainer's gym display name) and the
 * session date/time or challenge weeks. Never a member code, QR, DNI, TNT photo or email.
 */
import { formatShortDate } from "./dates";
import type { PushMessage } from "./push";

/** In-app notification types that also go to the phone. */
export const PUSH_NOTIFICATION_TYPES = ["friend_request", "friend_accepted", "session_invite", "trainer_routine", "challenge_invite"] as const;
export type PushNotificationType = (typeof PUSH_NOTIFICATION_TYPES)[number];

export function isPushNotificationType(type: string): type is PushNotificationType {
  return (PUSH_NOTIFICATION_TYPES as readonly string[]).includes(type);
}

export interface SocialPushContext {
  /** The notification id: the dedupe key (one push per notification). */
  notificationId: string;
  /** Display name of the actor (trainer: gym display name); null → their @username or "Alguien". */
  actorName: string | null;
  actorUsername: string | null;
  /** session_invite: date `YYYY-MM-DD` and `HH:MM`. */
  session?: { date: string; time: string } | null;
  /** challenge_invite: weeks of the challenge. */
  challengeWeeks?: number | null;
  /** trainer_routine: the proposal adjusts the member's current routine. */
  adjustedRoutine?: boolean;
}

/** The push for an in-app notification of `type`. */
export function socialPushMessage(type: PushNotificationType, ctx: SocialPushContext): PushMessage {
  const who = ctx.actorName?.trim() || (ctx.actorUsername ? `@${ctx.actorUsername}` : "Alguien");
  const base = { kind: "social" as const, dedupeKey: ctx.notificationId };
  switch (type) {
    case "friend_request":
      return { ...base, title: "Nueva solicitud de amistad", body: `${who} quiere ser tu amigo en la app.`, url: "/amigos?tab=solicitudes" };
    case "friend_accepted":
      return {
        ...base,
        title: "Solicitud aceptada",
        body: `${who} aceptó tu solicitud de amistad.`,
        url: ctx.actorUsername ? `/amigos/${encodeURIComponent(ctx.actorUsername)}` : "/amigos",
      };
    case "session_invite": {
      const when = ctx.session ? ` el ${formatShortDate(ctx.session.date)} a las ${ctx.session.time.slice(0, 5)}` : "";
      return { ...base, title: "Te invitan a entrenar", body: `${who} te invita a entrenar${when}.`, url: "/juntos#sesiones" };
    }
    case "trainer_routine":
      return {
        ...base,
        title: ctx.adjustedRoutine ? "Tu entrenador ajustó tu rutina" : "Tu entrenador te preparó una rutina",
        body: `${ctx.actorName?.trim() || "Tu entrenador"} ${ctx.adjustedRoutine ? "ajustó tu rutina" : "te preparó una rutina"}. Revísala y acéptala o recházala.`,
        url: "/rutina#propuestas",
      };
    case "challenge_invite":
      return {
        ...base,
        title: "Nuevo reto",
        body: ctx.challengeWeeks
          ? `${who} te reta a cumplir tu plan ${ctx.challengeWeeks} semanas seguidas.`
          : `${who} te retó a cumplir tu plan.`,
        url: "/juntos#retos",
      };
  }
}
