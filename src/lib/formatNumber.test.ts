import { describe, expect, it } from "vitest";
import { formatDecimal, formatInteger, localizeDecimals } from "./formatNumber";

describe("formatInteger", () => {
  it("always groups thousands with a dot, including 4-digit numbers", () => {
    expect(formatInteger(0)).toBe("0");
    expect(formatInteger(999)).toBe("999");
    expect(formatInteger(1234)).toBe("1.234");
    expect(formatInteger(12345)).toBe("12.345");
    expect(formatInteger(500000)).toBe("500.000");
    expect(formatInteger(1627370)).toBe("1.627.370");
  });
  it("rounds and keeps the sign", () => {
    expect(formatInteger(1234.6)).toBe("1.235");
    expect(formatInteger(-1234)).toBe("-1.234");
    expect(formatInteger(Number.NaN)).toBe("0");
  });
});

describe("formatDecimal", () => {
  it("uses a decimal comma and at most two decimals", () => {
    expect(formatDecimal(17.5)).toBe("17,5");
    expect(formatDecimal(20)).toBe("20");
    expect(formatDecimal(2.125)).toBe("2,13");
  });
});

describe("localizeDecimals", () => {
  it("rewrites decimal points between digits only", () => {
    expect(localizeDecimals("Nuevo récord: 17.5 kg en Press de banca.")).toBe("Nuevo récord: 17,5 kg en Press de banca.");
    expect(localizeDecimals("Récord de velocidad: 10 km/h")).toBe("Récord de velocidad: 10 km/h");
  });
});
