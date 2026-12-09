/**
 * Estimated Claude API cost of the coach (pure). Prices are USD per million tokens,
 * copied from Anthropic's published rates as of PRICES_SOURCE_DATE: input, output,
 * cache reads and 5-minute cache writes (the coach only uses the default 5-minute
 * cache). Re-check https://platform.claude.com/docs/en/about-claude/pricing before
 * pricing an offer on them; every figure the app shows is labelled "estimado".
 */

export const PRICES_SOURCE_DATE = "2026-11-03";

export interface RateCard {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
}

export interface ModelPrice extends RateCard {
  /** A second rate card for long prompts (Claude Haiku 5.5: prompts over 100K tokens). */
  longPrompt?: { aboveTokens: number } & RateCard;
}

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  // Two rate cards chosen by prompt length; cache reads 0.1x and 5-minute writes 1.25x the input rate.
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite5m: 0.125,
    longPrompt: { aboveTokens: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite5m: 0.625 },
  },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite5m: 2.5 },
  // Target of Claude Sonnet 5.5's server-side refusal fallback (cyber / frontier_llm declines).
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite5m: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 5 },
};

/** Unknown models are priced at the most expensive card above, so estimates never read low. */
export const UNKNOWN_MODEL_PRICE: ModelPrice = MODEL_PRICES["claude-opus-5-5"]!;

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
}

export const ZERO_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 };

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadInputTokens: a.cacheReadInputTokens + b.cacheReadInputTokens,
    cacheCreationInputTokens: a.cacheCreationInputTokens + b.cacheCreationInputTokens,
  };
}

export function priceFor(model: string): ModelPrice {
  return MODEL_PRICES[model] ?? UNKNOWN_MODEL_PRICE;
}

/**
 * Estimated USD cost of ONE API request (one sampling call: the long-prompt card is
 * chosen per request, from its whole prompt = uncached + cache read + cache write).
 */
export function estimateRequestCostUsd(model: string, usage: TokenUsage): number {
  const price = priceFor(model);
  const promptTokens = usage.inputTokens + usage.cacheReadInputTokens + usage.cacheCreationInputTokens;
  const card: RateCard = price.longPrompt && promptTokens > price.longPrompt.aboveTokens ? price.longPrompt : price;
  const usd =
    (usage.inputTokens * card.input +
      usage.outputTokens * card.output +
      usage.cacheReadInputTokens * card.cacheRead +
      usage.cacheCreationInputTokens * card.cacheWrite5m) /
    1_000_000;
  return roundUsd(usd);
}

/** Rounds to 6 decimals (the column's scale). */
export function roundUsd(usd: number): number {
  return Math.round(usd * 1_000_000) / 1_000_000;
}

/**
 * Estimated coach cost per member per month from a period's total: the period's
 * cost spread over the members who used the coach in it, scaled to 30 days.
 */
export function estimateMonthlyCostPerMember(totalUsd: number, activeMembers: number, periodDays: number): number {
  if (activeMembers <= 0 || periodDays <= 0) return 0;
  return roundUsd((totalUsd / activeMembers) * (30 / periodDays));
}

/** Share in percent (0-100, one decimal); 0 when the total is 0. */
export function percentOf(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}
