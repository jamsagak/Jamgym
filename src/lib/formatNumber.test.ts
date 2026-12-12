import { describe, expect, it } from "vitest";
import { formatDecimal, localizeDecimals } from "./formatNumber";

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
