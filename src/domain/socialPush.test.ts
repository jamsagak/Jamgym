import { describe, expect, it } from "vitest";
import { isPushNotificationType, PUSH_NOTIFICATION_TYPES, socialPushMessage } from "./socialPush";

const base = { notificationId: "6f1d2c3b-0000-4000-8000-000000000001", actorName: "Ana Torres", actorUsername: "ana" };

describe("socialPushMessage", () => {
  it("only pushes requests, accepted requests, invitations, trainer routines and challenges", () => {
    expect(PUSH_NOTIFICATION_TYPES).toEqual(["friend_request", "friend_accepted", "session_invite", "trainer_routine", "challenge_invite"]);
    for (const quiet of ["routine_copied", "session_accepted", "session_cancelled", "session_declined", "duo_completed", "challenge_accepted"]) {
      expect(isPushNotificationType(quiet)).toBe(false);
    }
  });

  it("uses the notification id as the dedupe key, kind social", () => {
    for (const type of PUSH_NOTIFICATION_TYPES) {
      const m = socialPushMessage(type, base);
      expect(m.kind).toBe("social");
      expect(m.dedupeKey).toBe(base.notificationId);
      expect(m.url.startsWith("/")).toBe(true);
    }
  });

  it("writes each text with the actor's name", () => {
    expect(socialPushMessage("friend_request", base)).toMatchObject({
      title: "Nueva solicitud de amistad",
      body: "Ana Torres quiere ser tu amigo en la app.",
      url: "/amigos?tab=solicitudes",
    });
    expect(socialPushMessage("friend_accepted", base)).toMatchObject({ body: "Ana Torres aceptó tu solicitud de amistad.", url: "/amigos/ana" });
    expect(socialPushMessage("session_invite", { ...base, session: { date: "2026-12-18", time: "18:30:00" } }).body).toMatch(
      /^Ana Torres te invita a entrenar el .+ a las 18:30\.$/,
    );
    expect(socialPushMessage("challenge_invite", { ...base, challengeWeeks: 4 }).body).toBe("Ana Torres te reta a cumplir tu plan 4 semanas seguidas.");
  });

  it("tells a new trainer routine from an adjustment", () => {
    expect(socialPushMessage("trainer_routine", { ...base, actorName: "Coach Luis" })).toMatchObject({
      title: "Tu entrenador te preparó una rutina",
      url: "/rutina#propuestas",
    });
    expect(socialPushMessage("trainer_routine", { ...base, actorName: "Coach Luis", adjustedRoutine: true }).title).toBe("Tu entrenador ajustó tu rutina");
  });

  it("falls back to the @username, then to Alguien", () => {
    expect(socialPushMessage("friend_request", { ...base, actorName: null }).body).toBe("@ana quiere ser tu amigo en la app.");
    expect(socialPushMessage("friend_request", { ...base, actorName: " ", actorUsername: null }).body).toBe("Alguien quiere ser tu amigo en la app.");
  });
});
