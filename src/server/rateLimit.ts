/**
 * In-memory fixed-window rate limiter, keyed per user. State lives in the server
 * process (the app runs as a single Node instance); a restart resets the counters.
 */
export interface RateLimiter {
  /** Counts one hit for `key`; false when the key already used its quota in this window. */
  hit(key: string, now?: number): boolean;
  reset(): void;
}

export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    hit(key, now = Date.now()) {
      const current = windows.get(key);
      if (!current || now - current.start >= windowMs) {
        // Drop expired entries now and then so the map does not grow without bound.
        if (windows.size > 1000) {
          for (const [k, w] of windows) if (now - w.start >= windowMs) windows.delete(k);
        }
        windows.set(key, { start: now, count: 1 });
        return true;
      }
      if (current.count >= limit) return false;
      current.count += 1;
      return true;
    },
    reset() {
      windows.clear();
    },
  };
}
