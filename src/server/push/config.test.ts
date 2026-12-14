import { describe, expect, it } from "vitest";
import { getPushConfig, isPushConfigured } from "./config";
import { schedulerEnabled } from "./scheduler";

const full = { VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv", VAPID_SUBJECT: "mailto:gym@example.com" };

describe("push config", () => {
  it("is on only with the three VAPID variables and a mailto:/https: subject", () => {
    expect(getPushConfig(full)).toEqual({ publicKey: "pub", privateKey: "priv", subject: "mailto:gym@example.com" });
    expect(isPushConfigured({ ...full, VAPID_SUBJECT: "https://gym.example.com" })).toBe(true);
    expect(isPushConfigured({ ...full, VAPID_SUBJECT: "gym@example.com" })).toBe(false);
    expect(isPushConfigured({ ...full, VAPID_PRIVATE_KEY: "" })).toBe(false);
    expect(isPushConfigured({})).toBe(false);
  });

  it("keeps the scheduler off in tests, when disabled or without VAPID keys", () => {
    expect(schedulerEnabled({ ...full, NODE_ENV: "production" })).toBe(true);
    expect(schedulerEnabled({ ...full, NODE_ENV: "production", PUSH_SCHEDULER: "off" })).toBe(false);
    expect(schedulerEnabled({ ...full, VITEST: "true" })).toBe(false);
    expect(schedulerEnabled({ ...full, NODE_ENV: "production", NEXT_PHASE: "phase-production-build" })).toBe(false);
    expect(schedulerEnabled({ NODE_ENV: "production" })).toBe(false);
  });
});
