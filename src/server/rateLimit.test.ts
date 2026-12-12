import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rateLimit";

describe("createRateLimiter", () => {
  it("allows `limit` hits per window and per key", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
    expect(limiter.hit("a", 0)).toBe(true);
    expect(limiter.hit("a", 1_000)).toBe(true);
    expect(limiter.hit("a", 2_000)).toBe(false);
    // Another user has their own quota.
    expect(limiter.hit("b", 2_000)).toBe(true);
  });

  it("starts a new window once the previous one expires", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
    expect(limiter.hit("a", 0)).toBe(true);
    expect(limiter.hit("a", 59_999)).toBe(false);
    expect(limiter.hit("a", 60_000)).toBe(true);
    limiter.reset();
    expect(limiter.hit("a", 60_001)).toBe(true);
  });
});
