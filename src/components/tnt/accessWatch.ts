/**
 * Decision rules of the /acceso welcome poll (pure, no browser APIs).
 *
 * The first answer sets the baseline (the event that was already there when the QR
 * opened). Only a different event id that is not older than the baseline opens the
 * welcome: TNT's timestamps are compared with each other only, never with the device
 * clock, so a phone with the wrong time still works.
 */

/** Poll interval while the QR is visible. */
export const ACCESS_POLL_INTERVAL_MS = 2_500;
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

export type WatchStep = { kind: "continue"; state: WatchState } | { kind: "stop" } | { kind: "show"; event: WatchedAccessEvent };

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
  return { kind: "show", event };
}

/** HTTP statuses after which the poll keeps trying (TNT or the network is having a moment). */
export const isRetryableStatus = (status: number): boolean => status === 429 || status === 502 || status === 503 || status === 504;

/** "Ana María Pérez" → "Ana"; blank → null. */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first : null;
}
