import { describe, expect, it } from "vitest";
import { addDays } from "./dates";
import { formatSleep, recoveryHint } from "./recovery";

const TODAY = "2026-12-06";
const baseline = (hr: number, n = 14) =>
  Array.from({ length: n }, (_, i) => ({ date: addDays(TODAY, -(i + 1)), sleepMinutes: 450, restingHr: hr }));

describe("recovery hint", () => {
  it("is never shown without today's sleep or resting HR", () => {
    expect(recoveryHint({ today: TODAY, days: [] })).toBeNull();
    expect(recoveryHint({ today: TODAY, days: baseline(55) })).toBeNull();
    expect(recoveryHint({ today: TODAY, days: [{ date: TODAY, sleepMinutes: null, restingHr: null }] })).toBeNull();
  });

  it("suggests a lighter session (RPE −1) after less than 6 h of sleep", () => {
    const hint = recoveryHint({ today: TODAY, days: [{ date: TODAY, sleepMinutes: 330, restingHr: null }] });
    expect(hint).toMatchObject({ status: "lighter", rpeAdjust: -1, restingHrBaseline: null });
    expect(hint?.reasons[0]).toContain("5 h 30 min");
  });

  it("suggests a lighter session when resting HR is ≥ 7 bpm above the 14-day average", () => {
    const hint = recoveryHint({ today: TODAY, days: [...baseline(55), { date: TODAY, sleepMinutes: 480, restingHr: 62 }] });
    expect(hint).toMatchObject({ status: "lighter", restingHrBaseline: 55 });
    expect(hint?.reasons).toHaveLength(1);
    expect(recoveryHint({ today: TODAY, days: [...baseline(55), { date: TODAY, sleepMinutes: 480, restingHr: 61 }] })?.status).toBe("ready");
  });

  it("is ready to train with normal sleep and resting HR", () => {
    const hint = recoveryHint({ today: TODAY, days: [...baseline(55), { date: TODAY, sleepMinutes: 360, restingHr: 56 }] });
    expect(hint).toMatchObject({ status: "ready", title: "Listo para entrenar", rpeAdjust: 0, reasons: [] });
  });

  it("needs at least 3 earlier days for the HR baseline and ignores days older than 14", () => {
    const old = [{ date: addDays(TODAY, -20), sleepMinutes: null, restingHr: 40 }];
    const twoDays = baseline(50, 2);
    const hint = recoveryHint({ today: TODAY, days: [...old, ...twoDays, { date: TODAY, sleepMinutes: null, restingHr: 70 }] });
    expect(hint).toMatchObject({ status: "ready", restingHrBaseline: null });
  });

  it("formats sleep durations", () => {
    expect(formatSleep(420)).toBe("7 h");
    expect(formatSleep(407)).toBe("6 h 47 min");
  });
});
