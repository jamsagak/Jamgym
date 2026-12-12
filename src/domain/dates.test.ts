import { describe, expect, it } from "vitest";
import { formatShortDate } from "./dates";

describe("formatShortDate", () => {
  it("formats an ISO date as d/m/yyyy", () => {
    expect(formatShortDate("2026-12-07")).toBe("7/12/2026");
    expect(formatShortDate("2027-01-31")).toBe("31/1/2027");
  });
});
