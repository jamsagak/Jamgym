/**
 * Minimal circuit breaker for the TNT adapter: after `threshold` consecutive
 * "unavailable" failures it opens for `cooldownMs` (calls fail fast, without waiting
 * for timeouts); then one trial call is let through (half-open). A success closes it.
 * In-process state: the app runs as a single Node instance.
 */
export interface CircuitBreaker {
  /** Whether a call may go out now. */
  canRequest(now?: number): boolean;
  recordSuccess(): void;
  recordFailure(now?: number): void;
  state(now?: number): "closed" | "open" | "half_open";
}

export function createCircuitBreaker({ threshold = 5, cooldownMs = 30_000 }: { threshold?: number; cooldownMs?: number } = {}): CircuitBreaker {
  let failures = 0;
  let openedAt: number | null = null;
  let trialInFlight = false;

  const state = (now = Date.now()) => {
    if (openedAt === null) return "closed" as const;
    return now - openedAt >= cooldownMs ? ("half_open" as const) : ("open" as const);
  };

  return {
    canRequest(now = Date.now()) {
      const s = state(now);
      if (s === "closed") return true;
      if (s === "open") return false;
      // Half-open: a single trial call at a time.
      if (trialInFlight) return false;
      trialInFlight = true;
      return true;
    },
    recordSuccess() {
      failures = 0;
      openedAt = null;
      trialInFlight = false;
    },
    recordFailure(now = Date.now()) {
      trialInFlight = false;
      failures += 1;
      if (openedAt !== null || failures >= threshold) openedAt = now;
    },
    state,
  };
}
