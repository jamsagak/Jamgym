import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COACH_DISABLED_MESSAGE, isCoachEnabled } from "@/ai/coach";
import { POST } from "./route";

const KEYS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "COACH_USE_ANT_PROFILE"] as const;

describe("POST /api/chat without credentials", () => {
  beforeEach(() => {
    for (const key of KEYS) vi.stubEnv(key, "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("returns the friendly Spanish message and never calls the API", async () => {
    const res = await POST(
      new Request("http://localhost/api/chat", { method: "POST", body: JSON.stringify({ message: "hola" }) }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: COACH_DISABLED_MESSAGE, achievements: [], aiEnabled: false });
  });

  it("rejects an invalid body", async () => {
    const res = await POST(new Request("http://localhost/api/chat", { method: "POST", body: "{}" }));
    expect(res.status).toBe(400);
  });
});

describe("isCoachEnabled", () => {
  it("needs a key, a token or the explicit profile opt-in", () => {
    const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;
    expect(isCoachEnabled(env({}))).toBe(false);
    expect(isCoachEnabled(env({ ANTHROPIC_API_KEY: "  " }))).toBe(false);
    expect(isCoachEnabled(env({ ANTHROPIC_API_KEY: "sk-test" }))).toBe(true);
    expect(isCoachEnabled(env({ ANTHROPIC_AUTH_TOKEN: "t" }))).toBe(true);
    expect(isCoachEnabled(env({ COACH_USE_ANT_PROFILE: "true" }))).toBe(true);
  });
});
