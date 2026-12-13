/**
 * Which Claude model serves each coach tier, and the per-model request parameters.
 * Owner decision (2026-12-13): every coach turn runs on Claude Haiku, with no escalation
 * to a stronger model, so the cost per member stays predictable. The routing code
 * (src/domain/coachRouting.ts) still picks a tier, which keeps the larger reply budget for
 * routine design and the one retry after an empty or failed reply, but both tiers run on
 * Haiku. COACH_MODEL_MODE / COACH_FAST_MODEL / COACH_SMART_MODEL are ignored.
 */
import type { CoachModelMode, CoachTier } from "@/domain/coachRouting";

export const DEFAULT_FAST_MODEL = "claude-haiku-5-5";
/** The smart tier also runs on Haiku (no escalation); kept as a name for the routing code. */
export const DEFAULT_SMART_MODEL = DEFAULT_FAST_MODEL;

/** Beta that enables the server-side refusal fallback (`fallbacks: "default"`). */
export const SERVER_SIDE_FALLBACK_BETA = "server-side-fallback-2026-07-01";
/**
 * Models known to offer a server-side refusal fallback with `fallbacks: "default"`.
 * Claude Haiku 5.5 has none (the param would be useless), so it is never sent there.
 */
const SERVER_SIDE_FALLBACK_MODELS: ReadonlySet<string> = new Set(["claude-sonnet-5-5", "claude-opus-5-5"]);

export interface CoachModelConfig {
  mode: CoachModelMode;
  models: Record<CoachTier, string>;
}

/** Always Haiku for both tiers (owner decision); environment overrides are ignored on purpose. */
export function coachModelConfig(): CoachModelConfig {
  return { mode: "auto", models: { fast: DEFAULT_FAST_MODEL, smart: DEFAULT_SMART_MODEL } };
}

/** Per-model knobs of one coach request (everything except system, tools and messages). */
export interface CoachRequestParams {
  model: string;
  max_tokens: number;
  output_config: { effort: "low" | "medium" };
  betas?: string[];
  fallbacks?: "default";
}

/**
 * Both tiers run at effort "medium":
 * - Haiku: "low" is the documented choice for short chat, but at "low" the model is
 *   more likely to skip a tool call or stop early under a long system prompt, and
 *   ours requires get_athlete_summary / get_recommendation before any number. At
 *   $0.50/MTok output the extra thinking costs fractions of a cent per turn.
 * - Sonnet: "medium" is the documented starting point for multistep tool use (routine
 *   design calls find_exercise many times, then create_routine).
 * Effort never changes within a model, so its prompt cache is never invalidated by it.
 *
 * max_tokens covers thinking + tool inputs + the reply: create_routine inputs are
 * large, logging turns are small. It is a cap, not a cost.
 */
export function coachRequestParams(model: string, tier: CoachTier): CoachRequestParams {
  const params: CoachRequestParams = {
    model,
    max_tokens: tier === "smart" ? 16000 : 8000,
    output_config: { effort: "medium" },
  };
  if (SERVER_SIDE_FALLBACK_MODELS.has(model)) {
    // A policy decline is retried on Anthropic's recommended fallback model inside the same call.
    params.betas = [SERVER_SIDE_FALLBACK_BETA];
    params.fallbacks = "default";
  }
  return params;
}
