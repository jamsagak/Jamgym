import { describe, expect, it } from "vitest";
import {
  addUsage,
  estimateMonthlyCostPerMember,
  estimateRequestCostUsd,
  MODEL_PRICES,
  percentOf,
  PRICES_SOURCE_DATE,
  priceFor,
  ZERO_USAGE,
} from "./coachPricing";

const usage = (inputTokens: number, outputTokens: number, cacheReadInputTokens = 0, cacheCreationInputTokens = 0) => ({
  inputTokens,
  outputTokens,
  cacheReadInputTokens,
  cacheCreationInputTokens,
});

describe("coach pricing", () => {
  it("records the date of the price table", () => {
    expect(PRICES_SOURCE_DATE).toBe("2026-11-03");
  });

  it("prices Claude Haiku 5.5 at $0.10 / $0.50 per MTok (prompts up to 100K tokens)", () => {
    expect(estimateRequestCostUsd("claude-haiku-5-5", usage(100_000, 0))).toBeCloseTo(0.01, 6);
    expect(estimateRequestCostUsd("claude-haiku-5-5", usage(0, 1_000_000))).toBeCloseTo(0.5, 6);
  });

  it("prices cache reads at 0.1x and 5-minute cache writes at 1.25x the Haiku input rate", () => {
    expect(estimateRequestCostUsd("claude-haiku-5-5", usage(0, 0, 100_000))).toBeCloseTo(0.001, 6);
    expect(estimateRequestCostUsd("claude-haiku-5-5", usage(0, 0, 0, 80_000))).toBeCloseTo(0.01, 6);
    expect(estimateRequestCostUsd("claude-haiku-5-5", usage(10_000, 0, 10_000, 10_000))).toBeCloseTo(0.001 + 0.0001 + 0.00125, 6);
  });

  it("switches Haiku to the long-prompt card above 100K prompt tokens (cached tokens included)", () => {
    // 60K uncached + 50K cache read = 110K prompt → $0.50 input, $0.05 cache read, $2.50 output.
    const cost = estimateRequestCostUsd("claude-haiku-5-5", usage(60_000, 1_000, 50_000));
    expect(cost).toBeCloseTo(0.03 + 0.0025 + 0.0025, 6);
    // Exactly 100K stays on the standard card.
    expect(estimateRequestCostUsd("claude-haiku-5-5", usage(100_000, 0))).toBeCloseTo(0.01, 6);
  });

  it("prices Claude Sonnet 5.5 at $2 / $10, cache reads $0.10 and 5-minute writes $2.50", () => {
    // A typical coach call: 1.5K new input, 9K cached system+tools, 400 output.
    const cost = estimateRequestCostUsd("claude-sonnet-5-5", usage(1_500, 400, 9_000));
    expect(cost).toBeCloseTo(0.003 + 0.004 + 0.0009, 6);
    expect(estimateRequestCostUsd("claude-sonnet-5-5", usage(0, 0, 0, 1_000_000))).toBeCloseTo(2.5, 6);
  });

  it("prices unknown models at the most expensive card so estimates never read low", () => {
    expect(priceFor("claude-unknown-9")).toEqual(MODEL_PRICES["claude-opus-5-5"]);
    expect(estimateRequestCostUsd("claude-unknown-9", usage(1_000_000, 0))).toBeCloseTo(4, 6);
  });

  it("adds usage field by field", () => {
    expect(addUsage(ZERO_USAGE, usage(1, 2, 3, 4))).toEqual(usage(1, 2, 3, 4));
    expect(addUsage(usage(1, 2, 3, 4), usage(10, 20, 30, 40))).toEqual(usage(11, 22, 33, 44));
  });

  it("estimates the monthly cost per member from a period", () => {
    expect(estimateMonthlyCostPerMember(12, 4, 30)).toBe(3);
    expect(estimateMonthlyCostPerMember(6, 4, 15)).toBe(3);
    expect(estimateMonthlyCostPerMember(5, 0, 30)).toBe(0);
  });

  it("computes percentages with one decimal", () => {
    expect(percentOf(1, 3)).toBe(33.3);
    expect(percentOf(0, 0)).toBe(0);
    expect(percentOf(5, 5)).toBe(100);
  });
});
