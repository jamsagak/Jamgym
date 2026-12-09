import { describe, expect, it } from "vitest";
import { coachModelConfig, coachRequestParams, SERVER_SIDE_FALLBACK_BETA } from "./models";

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

describe("coachModelConfig", () => {
  it("defaults to auto routing between Claude Haiku 5.5 and Claude Sonnet 5.5", () => {
    expect(coachModelConfig(env({}))).toEqual({ mode: "auto", models: { fast: "claude-haiku-5-5", smart: "claude-sonnet-5-5" } });
  });

  it("reads COACH_MODEL_MODE, COACH_FAST_MODEL and COACH_SMART_MODEL", () => {
    expect(
      coachModelConfig(env({ COACH_MODEL_MODE: "smart", COACH_FAST_MODEL: " claude-haiku-5-5 ", COACH_SMART_MODEL: "claude-opus-5-5" })),
    ).toEqual({ mode: "smart", models: { fast: "claude-haiku-5-5", smart: "claude-opus-5-5" } });
    expect(coachModelConfig(env({ COACH_MODEL_MODE: "nonsense", COACH_SMART_MODEL: "  " })).models.smart).toBe("claude-sonnet-5-5");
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
