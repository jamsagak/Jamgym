import { describe, expect, it } from "vitest";
import { createCircuitBreaker } from "./circuitBreaker";
import { isDevFakeTntEnabled, isTntEnabled, tntHttpConfig } from "./config";

describe("circuit breaker", () => {
  it("opens after the threshold, half-opens after the cooldown with a single trial", () => {
    const b = createCircuitBreaker({ threshold: 2, cooldownMs: 1000 });
    expect(b.canRequest(0)).toBe(true);
    b.recordFailure(0);
    expect(b.state(0)).toBe("closed");
    b.recordFailure(10);
    expect(b.state(10)).toBe("open");
    expect(b.canRequest(500)).toBe(false);
    expect(b.state(1010)).toBe("half_open");
    expect(b.canRequest(1010)).toBe(true);
    // Only one trial at a time.
    expect(b.canRequest(1011)).toBe(false);
    b.recordFailure(1020);
    expect(b.state(1500)).toBe("open");
    expect(b.canRequest(2021)).toBe(true);
    b.recordSuccess();
    expect(b.state(2021)).toBe("closed");
  });
});

describe("TNT configuration", () => {
  it("needs both TNT_API_URL and JAMGYM_INTEGRATION_SECRET", () => {
    expect(tntHttpConfig({ TNT_API_URL: "http://tnt:3000" })).toBeNull();
    expect(tntHttpConfig({ JAMGYM_INTEGRATION_SECRET: "x" })).toBeNull();
    expect(tntHttpConfig({ TNT_API_URL: " http://tnt:3000 ", JAMGYM_INTEGRATION_SECRET: "x" })).toEqual({ baseUrl: "http://tnt:3000", secret: "x" });
    expect(isTntEnabled({})).toBe(false);
  });

  it("the dev fake only runs in development, opted in, without TNT_API_URL", () => {
    expect(isDevFakeTntEnabled({ NODE_ENV: "development", TNT_DEV_FAKE: "true" })).toBe(true);
    expect(isDevFakeTntEnabled({ NODE_ENV: "production", TNT_DEV_FAKE: "true" })).toBe(false);
    expect(isDevFakeTntEnabled({ NODE_ENV: "test", TNT_DEV_FAKE: "true" })).toBe(false);
    expect(isDevFakeTntEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(isDevFakeTntEnabled({ NODE_ENV: "development", TNT_DEV_FAKE: "true", TNT_API_URL: "http://tnt" })).toBe(false);
  });
});
