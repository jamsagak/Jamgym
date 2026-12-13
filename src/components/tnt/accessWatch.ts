/**
 * Decision rules of the /acceso welcome poll (pure, no browser APIs).
 *
 * The first answer sets the baseline (the event that was already there when the QR
 * opened). Only a different event id that is not older than the baseline opens the
 * welcome: TNT's timestamps are compared with each other only, never with the device
 * clock, so a phone with the wrong time still works.
 */

/** Poll interval while the QR is visible, for the first {@link ACCESS_FAST_POLL_MS}. */
export const ACCESS_POLL_INTERVAL_MS = 2_500;
/** Most members scan within a couple of minutes of opening the QR: after that the poll slows down. */
export const ACCESS_FAST_POLL_MS = 2 * 60_000;
/** Poll interval after {@link ACCESS_FAST_POLL_MS}. */
export const ACCESS_SLOW_POLL_INTERVAL_MS = 6_000;
/** The longest wait a Retry-After answer can impose (the welcome must still feel live). */
export const ACCESS_MAX_RETRY_AFTER_MS = 30_000;
/** The poll gives up after this long. */
export const ACCESS_WATCH_LIMIT_MS = 10 * 60_000;

export interface WatchedAccessEvent {
  id: string;
  occurredAt: string;
  outcome: "granted" | "denied";
  reason: string | null;
  gymName: string | null;
}

export interface AccessAnswer {
  supported: boolean;
  event: WatchedAccessEvent | null;
}

export type WatchState = { baselineSet: false } | { baselineSet: true; baseline: { id: string; occurredAt: string } | null };

export const INITIAL_WATCH_STATE: WatchState = { baselineSet: false };

/** `show` carries the state to keep watching with (the shown event is the new baseline). */
export type WatchStep = { kind: "continue"; state: WatchState } | { kind: "stop" } | { kind: "show"; event: WatchedAccessEvent; state: WatchState };

const optionalText = (value: unknown): string | null | undefined =>
  value === null || value === undefined ? null : typeof value === "string" ? value : undefined;

/** The endpoint's 200 body, or null when it is not the expected shape (treated like a failed poll). */
export function parseAccessAnswer(json: unknown): AccessAnswer | null {
  if (typeof json !== "object" || json === null) return null;
  const { supported, event } = json as { supported?: unknown; event?: unknown };
  if (typeof supported !== "boolean") return null;
  if (event === null || event === undefined) return { supported, event: null };
  if (typeof event !== "object") return null;
  const e = event as Record<string, unknown>;
  const reason = optionalText(e.reason);
  const gymName = optionalText(e.gymName);
  if (typeof e.id !== "string" || !e.id || typeof e.occurredAt !== "string" || Number.isNaN(Date.parse(e.occurredAt))) return null;
  if ((e.outcome !== "granted" && e.outcome !== "denied") || reason === undefined || gymName === undefined) return null;
  return { supported, event: { id: e.id, occurredAt: e.occurredAt, outcome: e.outcome, reason: e.outcome === "denied" ? reason : null, gymName } };
}

/** What to do with one answer of the poll. */
export function nextWatchStep(state: WatchState, answer: AccessAnswer): WatchStep {
  if (!answer.supported) return { kind: "stop" };
  const { event } = answer;
  if (!state.baselineSet) {
    return { kind: "continue", state: { baselineSet: true, baseline: event ? { id: event.id, occurredAt: event.occurredAt } : null } };
  }
  if (!event || event.id === state.baseline?.id) return { kind: "continue", state };
  // A different but older event (e.g. the baseline check-in was voided): not a new arrival.
  if (state.baseline && Date.parse(event.occurredAt) < Date.parse(state.baseline.occurredAt)) return { kind: "continue", state };
  return { kind: "show", event, state: { baselineSet: true, baseline: { id: event.id, occurredAt: event.occurredAt } } };
}

/**
 * A granted event ends the watch; a denial keeps it going, because the member usually
 * sorts it out at reception and scans again.
 */
export const endsWatch = (event: WatchedAccessEvent): boolean => event.outcome === "granted";

/** HTTP statuses that end the poll: the session is gone or blocked. Anything else is tried again. */
export const isTerminalStatus = (status: number): boolean => status === 401 || status === 403;

/**
 * Wait before the next poll: 2.5 s at first, slower after two minutes, and never sooner
 * than a Retry-After (in seconds) from a 429/503, up to 30 s.
 */
export function pollDelay(elapsedMs: number, retryAfter: string | null = null): number {
  const base = elapsedMs < ACCESS_FAST_POLL_MS ? ACCESS_POLL_INTERVAL_MS : ACCESS_SLOW_POLL_INTERVAL_MS;
  const seconds = retryAfter !== null && /^\d+$/.test(retryAfter.trim()) ? Number(retryAfter.trim()) : 0;
  return Math.max(base, Math.min(seconds * 1_000, ACCESS_MAX_RETRY_AFTER_MS));
}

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
