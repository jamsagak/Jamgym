import { afterEach, describe, expect, it, vi } from "vitest";
import { appTimeZoneName, instantAt, nowTime, today } from "./clock";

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

  it("appTimeZoneName prefers APP_TIMEZONE and falls back to Lima, never the server zone", () => {
    vi.stubEnv("APP_TIMEZONE", "America/Bogota");
    expect(appTimeZoneName()).toBe("America/Bogota");
    vi.stubEnv("APP_TIMEZONE", "");
    expect(appTimeZoneName()).toBe("America/Lima");
  });

  it("without APP_TIMEZONE, 20:00 in Lima is still today there (not tomorrow in UTC)", () => {
    vi.stubEnv("APP_TIMEZONE", "");
    // 2026-12-15 20:30 in Lima = 2026-12-16 01:30 UTC.
    const at = new Date("2026-12-16T01:30:00Z");
    expect(today(at)).toBe("2026-12-15");
    expect(nowTime(at)).toBe("20:30");
  });

  it("instantAt is the inverse of today() and nowTime()", () => {
    vi.stubEnv("APP_TIMEZONE", "America/Lima");
    const at = instantAt("2026-12-20", "10:30");
    expect(at.toISOString()).toBe("2026-12-20T15:30:00.000Z");
    expect(today(at)).toBe("2026-12-20");
    expect(nowTime(at)).toBe("10:30");
    // Across a DST change (Madrid moves to summer time on 2026-03-29).
    expect(instantAt("2026-03-29", "12:00", "Europe/Madrid").toISOString()).toBe("2026-03-29T10:00:00.000Z");
    expect(instantAt("2026-03-28", "12:00", "Europe/Madrid").toISOString()).toBe("2026-03-28T11:00:00.000Z");
  });
});
