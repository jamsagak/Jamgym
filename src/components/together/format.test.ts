import { describe, expect, it } from "vitest";
import { dayLabel, personLabel, rankingPeriodLabel, sessionLabel, shortPersonLabel } from "./format";

describe("together format helpers", () => {
  const today = "2026-12-12"; // Saturday

  it("labels today, tomorrow and yesterday", () => {
    expect(dayLabel("2026-12-12", today)).toBe("Hoy");
    expect(dayLabel("2026-12-13", today)).toBe("Mañana");
    expect(dayLabel("2026-12-11", today)).toBe("Ayer");
  });

  it("labels other dates with a short weekday and day/month", () => {
    expect(dayLabel("2026-12-14", today)).toBe("Lun 14/12");
    expect(dayLabel("2027-01-03", today)).toBe("Dom 3/1");
  });

  it("joins day and time", () => {
    expect(sessionLabel("2026-12-13", "18:00", today)).toBe("Mañana · 18:00");
  });

  it("falls back to the username", () => {
    expect(personLabel({ name: "Ana", username: "ana" })).toBe("Ana");
    expect(personLabel({ name: null, username: "ana" })).toBe("@ana");
  });
});

describe("ranking labels", () => {
  it("first name for the podium, falling back to the username", () => {
    expect(shortPersonLabel({ name: "Ana María López", username: "ana" })).toBe("Ana");
    expect(shortPersonLabel({ name: "  ", username: "ana" })).toBe("@ana");
    expect(shortPersonLabel({ name: null, username: "beto" })).toBe("@beto");
  });

  it("a week names its days; across months both months", () => {
    expect(rankingPeriodLabel("semana", "2026-12-07", "2026-12-13")).toBe("7 – 13 dic");
    expect(rankingPeriodLabel("semana", "2026-12-28", "2027-01-03")).toBe("28 dic – 3 ene");
  });

  it("a month is its capitalized name and year", () => {
    expect(rankingPeriodLabel("mes", "2026-12-01", "2026-12-31")).toBe("Diciembre 2026");
    expect(rankingPeriodLabel("mes", "2027-02-01", "2027-02-28")).toBe("Febrero 2027");
  });
});
