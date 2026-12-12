import { afterEach, describe, expect, it, vi } from "vitest";
import { appTimeZoneName, nowTime, today } from "./clock";

describe("clock", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("nowTime returns 24 h HH:MM in APP_TIMEZONE", () => {
    vi.stubEnv("APP_TIMEZONE", "America/Mexico_City");
    // 2026-03-02T00:05Z is 2026-03-01 18:05 in Mexico City (UTC-6, no DST).
    const now = new Date("2026-03-02T00:05:00Z");
    expect(nowTime(now)).toBe("18:05");
    expect(today(now)).toBe("2026-03-01");
  });

  it("nowTime uses 00 for midnight, never 24", () => {
    vi.stubEnv("APP_TIMEZONE", "UTC");
    expect(nowTime(new Date("2026-03-02T00:00:30Z"))).toBe("00:00");
  });

  it("nowTime falls back to the server zone", () => {
    vi.stubEnv("APP_TIMEZONE", "");
    expect(nowTime()).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
  });

  it("appTimeZoneName prefers APP_TIMEZONE and falls back to the server zone", () => {
    vi.stubEnv("APP_TIMEZONE", "America/Bogota");
    expect(appTimeZoneName()).toBe("America/Bogota");
    vi.stubEnv("APP_TIMEZONE", "");
    expect(appTimeZoneName()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
});
