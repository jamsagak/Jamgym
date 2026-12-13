import { describe, expect, it } from "vitest";
import { coachQuotaLabel, coachQuotaMessage, evaluateCoachQuota, type CoachCaps, type CoachQuotaUsage } from "./coachQuota";

const CAPS: CoachCaps = { dailyMessages: 40, dailyUsd: 0.5, monthlyUsd: 5, includeAdmins: false };
const IDLE: CoachQuotaUsage = { messagesToday: 0, spentTodayUsd: 0, spentMonthUsd: 0, turnInFlight: false };

describe("evaluateCoachQuota", () => {
  it("allows members under every limit and counts the remaining messages", () => {
    expect(evaluateCoachQuota(false, { ...IDLE, messagesToday: 39 }, CAPS)).toEqual({ allowed: true, remaining: 1 });
  });

  it("stops members at the daily message limit", () => {
    expect(evaluateCoachQuota(false, { ...IDLE, messagesToday: 40 }, CAPS)).toEqual({ allowed: false, reason: "limit" });
  });

  it("stops members at the daily and the monthly spend caps (the monthly one wins)", () => {
    expect(evaluateCoachQuota(false, { ...IDLE, spentTodayUsd: 0.5 }, CAPS)).toEqual({ allowed: false, reason: "daily_cost" });
    expect(evaluateCoachQuota(false, { ...IDLE, spentTodayUsd: 0.6, spentMonthUsd: 5.01 }, CAPS)).toEqual({ allowed: false, reason: "monthly_cost" });
    expect(evaluateCoachQuota(false, { ...IDLE, spentTodayUsd: 0.49, spentMonthUsd: 4.99 }, CAPS)).toMatchObject({ allowed: true });
  });

  it("a null cap means no cap", () => {
    const caps = { ...CAPS, dailyUsd: null, monthlyUsd: null };
    expect(evaluateCoachQuota(false, { ...IDLE, spentTodayUsd: 99, spentMonthUsd: 999 }, caps)).toMatchObject({ allowed: true });
  });

  it("holds a member's new message while the previous turn is still running", () => {
    expect(evaluateCoachQuota(false, { ...IDLE, turnInFlight: true }, CAPS)).toEqual({ allowed: false, reason: "busy" });
  });

  it("admins are unlimited unless the caps include them, and never get the message limit", () => {
    const heavy = { messagesToday: 500, spentTodayUsd: 9, spentMonthUsd: 90, turnInFlight: true };
    expect(evaluateCoachQuota(true, heavy, CAPS)).toEqual({ allowed: true, remaining: null });
    const withAdmins = { ...CAPS, includeAdmins: true };
    expect(evaluateCoachQuota(true, heavy, withAdmins)).toEqual({ allowed: false, reason: "monthly_cost" });
    expect(evaluateCoachQuota(true, { ...IDLE, messagesToday: 500 }, withAdmins)).toEqual({ allowed: true, remaining: null });
    expect(evaluateCoachQuota(true, { ...IDLE, turnInFlight: true }, withAdmins)).toEqual({ allowed: false, reason: "busy" });
  });
});

describe("coachQuotaMessage", () => {
  it("is friendly Latin American Spanish and never shows amounts or configuration", () => {
    for (const reason of ["busy", "limit", "daily_cost", "monthly_cost"] as const) {
      const text = coachQuotaMessage(reason, CAPS, "Coach TNT");
      expect(text).not.toMatch(/\$|USD|COACH_|ANTHROPIC|\d+[.,]\d/);
      expect(text).not.toMatch(/\b(has llegado|vale|móvil|vosotros)\b/i);
    }
    expect(coachQuotaMessage("limit", CAPS, "Coach TNT")).toContain("40 mensajes");
    expect(coachQuotaMessage("monthly_cost", CAPS, "Coach TNT")).toContain("Coach TNT");
  });
});

describe("coachQuotaLabel (BHC-13)", () => {
  it("says how many messages are left today", () => {
    expect(coachQuotaLabel(38, 40)).toBe("Te quedan 38 de 40 mensajes hoy.");
    expect(coachQuotaLabel(1, 40)).toBe("Te queda 1 mensaje hoy.");
    expect(coachQuotaLabel(0, 40)).toBe("Ya usaste tus 40 mensajes de hoy. Mañana tienes 40 más.");
  });
});
