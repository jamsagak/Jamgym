/**
 * The welcome after a granted door scan: the words of the /acceso overlay and of the phone
 * push sent at the same moment (so the phone vibrates and sounds, iPhone included). Pure.
 *
 * Privacy: the push carries only the first name and fixed words, never the gym's name, the
 * event's time, the QR, the member code or anything else from TNT's answer.
 */
import type { PushMessage } from "./push";

/**
 * The welcome's words. Neutral on purpose: the profile's sex is biological and only feeds
 * the formulas, so it never picks "Bienvenido" or "Bienvenida".
 */
export function welcomeCopy(firstName: string | null): { heading: string; line: string } {
  return {
    heading: firstName ? `¡Hola, ${firstName}!` : "¡Hola!",
    line: "Te damos la bienvenida. Es hora de entrenar.",
  };
}

/** "Ana María Pérez" → "Ana"; blank → null. */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first : null;
}

/**
 * Only a scan this recent gets the push: opening the QR later in the day must not greet
 * again for the morning's entry. Matches the 3-minute watch of the QR screen.
 */
export const ACCESS_PUSH_MAX_AGE_MS = 3 * 60_000;
/** Lock-screen tag of the welcome push (a new scan replaces the previous welcome). */
export const ACCESS_PUSH_TAG = "access-welcome";
/** TNT's clock may run a little ahead of ours. */
const ACCESS_PUSH_CLOCK_SKEW_MS = 60_000;

export interface AccessPushEvent {
  id: string;
  occurredAt: string;
  outcome: "granted" | "denied";
}

/**
 * The welcome push for a door event, or null when there is none to send: a denial, a
 * scan older than {@link ACCESS_PUSH_MAX_AGE_MS}, or a timestamp that cannot be read.
 * One push per event: the event id is only the server-side dedupe key, the payload's tag is
 * fixed, so no TNT identifier ever reaches the phone.
 */
export function accessWelcomePush(firstName: string | null, event: AccessPushEvent, now: Date): PushMessage | null {
  if (event.outcome !== "granted" || !event.id) return null;
  const at = Date.parse(event.occurredAt);
  if (!Number.isFinite(at)) return null;
  const age = now.getTime() - at;
  if (age > ACCESS_PUSH_MAX_AGE_MS || age < -ACCESS_PUSH_CLOCK_SKEW_MS) return null;
  const copy = welcomeCopy(firstName);
  return { kind: "access", dedupeKey: `access:${event.id}`, tag: ACCESS_PUSH_TAG, title: copy.heading, body: copy.line, url: "/" };
}
