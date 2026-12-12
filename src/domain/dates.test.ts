import { describe, expect, it } from "vitest";
import { formatDayLabel, formatRelative, formatShortDate } from "./dates";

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
});
