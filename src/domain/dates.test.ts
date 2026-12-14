import { describe, expect, it } from "vitest";
import { formatDayLabel, formatRelative, formatShortDate, monthRange } from "./dates";

describe("formatShortDate", () => {
  it("formats an ISO date as d/m/yyyy", () => {
    expect(formatShortDate("2026-12-07")).toBe("7/12/2026");
    expect(formatShortDate("2027-01-31")).toBe("31/1/2027");
  });
});

describe("formatDayLabel", () => {
  it("formats a header, a short date and a weekday in Spanish without dots", () => {
    expect(formatDayLabel("2026-12-12", "header")).toBe("sábado 12 dic");
    expect(formatDayLabel("2026-12-12", "short")).toBe("12 dic");
    expect(formatDayLabel("2026-12-12", "weekday")).toBe("sáb");
    expect(formatDayLabel("2027-01-04", "header")).toBe("lunes 4 ene");
  });
});

describe("formatRelative", () => {
  const now = new Date(2026, 11, 12, 18, 30);
  it("says ahora, minutes and hours for today", () => {
    expect(formatRelative(new Date(2026, 11, 12, 18, 30, 20), now)).toBe("ahora");
    expect(formatRelative(new Date(2026, 11, 12, 18, 25), now)).toBe("hace 5 min");
    expect(formatRelative(new Date(2026, 11, 12, 16, 10), now)).toBe("hace 2 h");
  });
  it("says ayer for yesterday and a short date before that", () => {
    expect(formatRelative(new Date(2026, 11, 11, 23, 0), now)).toBe("ayer");
    expect(formatRelative(new Date(2026, 11, 3, 9, 0), now)).toBe("3 dic");
  });

  describe("in the app time zone (America/Lima, UTC-5) regardless of the server's zone", () => {
    const lima = "America/Lima";
    // 2026-12-12 20:30 in Lima = 2026-12-13 01:30 UTC: a UTC server is already on the 13th.
    const evening = new Date("2026-12-13T01:30:00Z");

    it("counts hours since a same-day Lima morning instead of saying ayer", () => {
      // 2026-12-12 09:00 Lima = 14:00 UTC (the 12th in both zones, but 'now' is the 13th in UTC).
      expect(formatRelative(new Date("2026-12-12T14:00:00Z"), evening, lima)).toBe("hace 11 h");
    });

    it("says ayer for the previous Lima day even when UTC calls it today", () => {
      // 2026-12-11 22:00 Lima = 2026-12-12 03:00 UTC.
      expect(formatRelative(new Date("2026-12-12T03:00:00Z"), evening, lima)).toBe("ayer");
    });

    it("labels older days with the Lima calendar date", () => {
      // 2026-12-05 21:00 Lima = 2026-12-06 02:00 UTC.
      expect(formatRelative(new Date("2026-12-06T02:00:00Z"), evening, lima)).toBe("5 dic");
    });

    it("agrees with UTC when the app zone is UTC", () => {
      expect(formatRelative(new Date("2026-12-12T14:00:00Z"), evening, "UTC")).toBe("ayer");
      expect(formatRelative(new Date("2026-12-12T03:00:00Z"), evening, "UTC")).toBe("ayer");
      expect(formatRelative(new Date("2026-12-13T00:10:00Z"), evening, "UTC")).toBe("hace 1 h");
    });
  });
});

describe("monthRange", () => {
  it("first and last day of the month, leap years included", () => {
    expect(monthRange("2026-12-13")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(monthRange("2026-02-10")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(monthRange("2028-02-01")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(monthRange("2026-11-30")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(monthRange("2027-01-01")).toEqual({ start: "2027-01-01", end: "2027-01-31" });
  });
});
