import { describe, expect, it } from "vitest";
import { shortDisplayName } from "./displayName";

describe("shortDisplayName", () => {
  it("keeps the first word and the initial of the last word, without a period", () => {
    expect(shortDisplayName("Javier Marval")).toBe("Javier M");
    expect(shortDisplayName("María José Pérez Gómez")).toBe("María G");
  });

  it("capitalises the first letter and the initial, keeping the rest of the casing", () => {
    expect(shortDisplayName("javier")).toBe("Javier");
    expect(shortDisplayName("javier marval")).toBe("Javier M");
    expect(shortDisplayName("JP McDonald")).toBe("JP M");
  });

  it("trims and collapses whitespace", () => {
    expect(shortDisplayName("  Javier    Marval  ")).toBe("Javier M");
    expect(shortDisplayName("Javier\t\nMarval")).toBe("Javier M");
  });

  it("returns null for empty, blank or missing names", () => {
    expect(shortDisplayName("")).toBeNull();
    expect(shortDisplayName("   ")).toBeNull();
    expect(shortDisplayName(null)).toBeNull();
    expect(shortDisplayName(undefined)).toBeNull();
  });

  it("handles an initial outside the basic latin range", () => {
    expect(shortDisplayName("Ana Ñúñez")).toBe("Ana Ñ");
  });
});
