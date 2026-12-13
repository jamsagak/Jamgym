import { describe, expect, it } from "vitest";
import { coachModelConfig, coachRequestParams, SERVER_SIDE_FALLBACK_BETA } from "./models";

describe("coachModelConfig", () => {
  it("always runs both tiers on Claude Haiku 5.5 (owner decision), whatever the environment says", () => {
    const expected = { mode: "auto", models: { fast: "claude-haiku-5-5", smart: "claude-haiku-5-5" } };
    expect(coachModelConfig()).toEqual(expected);
    process.env.COACH_SMART_MODEL = "claude-sonnet-5-5";
    process.env.COACH_MODEL_MODE = "smart";
    try {
      expect(coachModelConfig()).toEqual(expected);
    } finally {
      delete process.env.COACH_SMART_MODEL;
      delete process.env.COACH_MODEL_MODE;
    }
  });
});

describe("coachRequestParams", () => {
  it("Haiku: effort medium and no fallbacks param (it has no server-side fallback)", () => {
    const params = coachRequestParams("claude-haiku-5-5", "fast");
    expect(params).toEqual({ model: "claude-haiku-5-5", max_tokens: 8000, output_config: { effort: "medium" } });
  });

  it("Sonnet: effort medium with the server-side refusal fallback", () => {
    expect(coachRequestParams("claude-sonnet-5-5", "smart")).toEqual({
      model: "claude-sonnet-5-5",
      max_tokens: 16000,
      output_config: { effort: "medium" },
      betas: [SERVER_SIDE_FALLBACK_BETA],
      fallbacks: "default",
    });
  });
});
