import { describe, expect, it } from "vitest";
import { pulseCount } from "./haptics";

describe("pulseCount", () => {
  it("counts the vibrating steps of a pattern", () => {
    expect(pulseCount([150, 90, 220])).toBe(2);
    expect(pulseCount([300, 120, 300, 120, 300])).toBe(3);
  });

  it("treats a single duration as one pulse and zero as none", () => {
    expect(pulseCount(200)).toBe(1);
    expect(pulseCount(0)).toBe(0);
    expect(pulseCount([0, 100, 0])).toBe(0);
  });
});
