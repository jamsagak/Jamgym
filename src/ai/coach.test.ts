/**
 * runCoachTurn with a fake tool runner: routing, per-model request params, the one-time
 * escalation to the smart model and usage tracking. Never touches the network or the DB.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { BetaToolRunnerParams } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { estimateRequestCostUsd } from "@/domain/coachPricing";

const chat = vi.hoisted(() => ({ history: vi.fn(), save: vi.fn() }));
vi.mock("@/server/coach/chatRepository", () => ({ getRecentChatMessages: chat.history, saveChatMessage: chat.save }));
const usage = vi.hoisted(() => ({ signals: vi.fn(), record: vi.fn() }));
vi.mock("@/server/coach/usageEvents", () => ({ getCoachRoutingSignals: usage.signals, recordCoachUsage: usage.record }));
const workouts = vi.hoisted(() => ({ log: vi.fn() }));
vi.mock("@/server/workouts/service", () => ({
  logWorkout: workouts.log,
  deleteLastWorkout: vi.fn(),
  getExerciseHistory: vi.fn(),
}));

const { COACH_DONE_MESSAGE, COACH_EMPTY_MESSAGE, COACH_PARTIAL_MESSAGE, COACH_REFUSAL_MESSAGE, MAX_ITERATIONS, messageUsage, runCoachTurn } =
  await import("./coach");
type CoachToolRunner = import("./coach").CoachToolRunner;

const USER = { id: "00000000-0000-4000-8000-000000000001", isAdmin: false };
const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";
const AUTO_ENV = {} as NodeJS.ProcessEnv;

interface FakeMessage {
  text?: string;
  stop?: Anthropic.Beta.BetaMessage["stop_reason"];
  tokens?: [input: number, output: number, cacheRead?: number, cacheWrite?: number];
  /** Tools the fake runner executes after yielding this message (as the SDK runner does). */
  callTools?: { name: string; input: unknown }[];
}
type FakeStep = FakeMessage | { throw: unknown };

function message(model: string, m: FakeMessage): Anthropic.Beta.BetaMessage {
  const [input, output, cacheRead = 0, cacheWrite = 0] = m.tokens ?? [100, 20];
  const content: unknown[] = [];
  if (m.text) content.push({ type: "text", text: m.text, citations: null });
  for (const call of m.callTools ?? []) content.push({ type: "tool_use", id: `tu_${call.name}`, name: call.name, input: call.input });
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason: m.stop ?? (m.callTools?.length ? "tool_use" : "end_turn"),
    stop_sequence: null,
    usage: {
      input_tokens: input,
      output_tokens: output,
      cache_read_input_tokens: cacheRead,
      cache_creation_input_tokens: cacheWrite,
      cache_creation: null,
      iterations: null,
    },
  } as unknown as Anthropic.Beta.BetaMessage;
}

/** A fake runner: one script (list of API calls) per attempt, recording each attempt's params. */
function fakeRunner(...attempts: FakeStep[][]) {
  const calls: BetaToolRunnerParams[] = [];
  const runTools: CoachToolRunner = (params) => {
    calls.push(params);
    const script = attempts[calls.length - 1] ?? [];
    return (async function* () {
      for (const step of script) {
        if ("throw" in step) throw step.throw;
        yield message(params.model, step);
        for (const call of step.callTools ?? []) {
          const tool = params.tools.find((t) => "name" in t && t.name === call.name) as { run: (input: unknown) => unknown } | undefined;
          await tool?.run(call.input);
        }
      }
    })();
  };
  return { runTools, calls };
}

const apiError = () => new Anthropic.InternalServerError(500, { type: "error", error: { type: "api_error", message: "boom" } }, "boom", new Headers());
const rateLimit = () =>
  new Anthropic.RateLimitError(429, { type: "error", error: { type: "rate_limit_error", message: "slow" } }, "slow", new Headers());

const recorded = () => usage.record.mock.calls.map(([event]) => event as Record<string, unknown>);

beforeEach(() => {
  chat.history.mockReset().mockResolvedValue([]);
  chat.save.mockReset().mockResolvedValue({});
  usage.signals.mockReset().mockResolvedValue({ recentFailures: 0, previousTier: null, previousReason: null });
  usage.record.mockReset().mockResolvedValue(undefined);
  workouts.log.mockReset().mockResolvedValue({ unlocked: [{ code: "first_workout", title: "Primer entreno", xp: 50 }] });
});

describe("runCoachTurn routing and request params", () => {
  it("routes an everyday message to Haiku with no fallbacks param", async () => {
    const { runTools, calls } = fakeRunner([{ text: "¡Buen trabajo!" }]);
    const result = await runCoachTurn(USER, "hice press de banca 3x10 con 15 kg", { runTools, env: AUTO_ENV });

    expect(result.reply).toBe("¡Buen trabajo!");
    expect(calls).toHaveLength(1);
    const params = calls[0]!;
    expect(params.model).toBe(HAIKU);
    expect(params.output_config).toEqual({ effort: "medium" });
    expect(params).not.toHaveProperty("fallbacks");
    expect(params).not.toHaveProperty("betas");
    expect(params.max_iterations).toBe(MAX_ITERATIONS);
    // The static system prompt is one cached block.
    expect(params.system).toEqual([expect.objectContaining({ type: "text", cache_control: { type: "ephemeral" } })]);
    // Plus automatic caching of the conversation tail for the tool-loop iterations.
    expect(params.cache_control).toEqual({ type: "ephemeral" });
    expect(recorded()).toEqual([expect.objectContaining({ model: HAIKU, tier: "fast", routeReason: "routine", escalated: false, outcome: "ok" })]);
  });

  it("routes a pain report to Sonnet with the server-side fallback", async () => {
    const { runTools, calls } = fakeRunner([{ text: "Para y descansa." }]);
    await runCoachTurn(USER, "me duele un poco la pierna después del entreno", { runTools, env: AUTO_ENV });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      model: SONNET,
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    expect(recorded()).toEqual([expect.objectContaining({ model: SONNET, tier: "smart", routeReason: "health_risk" })]);
  });

  it("uses the routing signals: a failed previous turn sends the next one to Sonnet", async () => {
    usage.signals.mockResolvedValue({ recentFailures: 1, previousTier: "fast", previousReason: "routine" });
    const { runTools, calls } = fakeRunner([{ text: "Vamos de nuevo." }]);
    await runCoachTurn(USER, "hola", { runTools, env: AUTO_ENV });
    expect(calls[0]!.model).toBe(SONNET);
    expect(recorded()[0]).toMatchObject({ routeReason: "previous_failure" });
  });

  it("honours COACH_MODEL_MODE and custom model ids", async () => {
    const { runTools, calls } = fakeRunner([{ text: "ok" }]);
    const env = { COACH_MODEL_MODE: "smart", COACH_SMART_MODEL: "claude-opus-5-5" } as unknown as NodeJS.ProcessEnv;
    await runCoachTurn(USER, "hola", { runTools, env });
    expect(calls[0]).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default" });
    expect(recorded()[0]).toMatchObject({ routeReason: "forced_smart" });
  });
});

describe("runCoachTurn with a reserved message", () => {
  it("does not save the reserved message again and leaves it out of the history", async () => {
    const at = new Date("2026-12-10T10:00:00Z");
    chat.history.mockResolvedValue([
      { id: "m1", role: "user", content: "hola", createdAt: at },
      { id: "m2", role: "assistant", content: "¡Hola!", createdAt: at },
      { id: "reserved", role: "user", content: "¿qué me toca hoy?", createdAt: at },
    ]);
    const { runTools, calls } = fakeRunner([{ text: "Hoy toca pierna." }]);
    await runCoachTurn(USER, "¿qué me toca hoy?", { runTools, env: AUTO_ENV, userMessageId: "reserved" });

    // One extra row is read so the history keeps its full length without the reserved one.
    expect(chat.history).toHaveBeenCalledWith(USER.id, 21);
    const sent = calls[0]!.messages;
    expect(sent.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(String(sent[2]!.content)).toContain("¿qué me toca hoy?");
    expect(sent.filter((m) => String(m.content).includes("¿qué me toca hoy?"))).toHaveLength(1);
    // Only the reply is saved.
    expect(chat.save.mock.calls.map(([, role]) => role)).toEqual(["assistant"]);
  });
});

describe("runCoachTurn escalation", () => {
  it("retries an empty fast reply once on Sonnet without saving the user message twice", async () => {
    const { runTools, calls } = fakeRunner([{ text: "" }], [{ text: "Aquí tienes tu respuesta." }]);
    const result = await runCoachTurn(USER, "¿qué me toca hoy?", { runTools, env: AUTO_ENV });

    expect(result.reply).toBe("Aquí tienes tu respuesta.");
    expect(calls.map((c) => c.model)).toEqual([HAIKU, SONNET]);
    // Same conversation for the retry.
    expect(calls[1]!.messages).toEqual(calls[0]!.messages);
    expect(chat.save.mock.calls.map(([, role]) => role)).toEqual(["user", "assistant"]);
    expect(recorded()).toEqual([
      expect.objectContaining({ model: HAIKU, escalated: false, outcome: "empty", routeReason: "routine" }),
      expect.objectContaining({ model: SONNET, tier: "smart", escalated: true, outcome: "ok", routeReason: "escalation_empty" }),
    ]);
  });

  it("retries after an API error other than rate limit / auth", async () => {
    const { runTools, calls } = fakeRunner([{ throw: apiError() }], [{ text: "Listo." }]);
    const result = await runCoachTurn(USER, "¿qué me toca hoy?", { runTools, env: AUTO_ENV });
    expect(result.reply).toBe("Listo.");
    expect(calls.map((c) => c.model)).toEqual([HAIKU, SONNET]);
    expect(recorded()[0]).toMatchObject({ outcome: "error", iterations: 0 });
  });

  it("aborts a turn that passes its deadline and does not start a second attempt (SEC-1)", async () => {
    const calls: BetaToolRunnerParams[] = [];
    const runTools: CoachToolRunner = (params, { signal }) => {
      calls.push(params);
      return (async function* () {
        // A tool loop that never ends on its own: only the deadline stops it.
        await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Anthropic.APIUserAbortError())));
        yield message(params.model, { text: "nunca" });
      })();
    };
    await expect(runCoachTurn(USER, "¿qué me toca hoy?", { runTools, env: AUTO_ENV, deadlineMs: 20 })).rejects.toBeInstanceOf(
      Anthropic.APIUserAbortError,
    );
    expect(calls).toHaveLength(1);
    expect(recorded()).toEqual([expect.objectContaining({ outcome: "error", escalated: false })]);
  });

  it("retries a refusal and a run that hit the iteration cap", async () => {
    const refusal = fakeRunner([{ stop: "refusal" }], [{ text: "Claro." }]);
    expect((await runCoachTurn(USER, "hola", { runTools: refusal.runTools, env: AUTO_ENV })).reply).toBe("Claro.");
    expect(refusal.calls).toHaveLength(2);

    usage.record.mockClear();
    // Read-only tool calls until the cap: nothing changed, so the retry is safe.
    const capped = Array.from({ length: MAX_ITERATIONS }, () => ({ stop: "tool_use" as const, text: "" }));
    const loop = fakeRunner(capped, [{ text: "Hecho." }]);
    expect((await runCoachTurn(USER, "hola", { runTools: loop.runTools, env: AUTO_ENV })).reply).toBe("Hecho.");
    expect(recorded()[0]).toMatchObject({ outcome: "max_iterations", iterations: MAX_ITERATIONS });
    expect(recorded()[1]).toMatchObject({ routeReason: "escalation_max_iterations" });
  });

  it("treats a reply cut off by max_tokens as a failure and retries it on Sonnet", async () => {
    const { runTools, calls } = fakeRunner(
      [{ text: "Voy a crear tu rutina de 4 días...", stop: "max_tokens" }],
      [{ text: "Rutina creada." }],
    );
    const result = await runCoachTurn(USER, "¿qué me toca hoy?", { runTools, env: AUTO_ENV });

    expect(result.reply).toBe("Rutina creada.");
    expect(calls.map((c) => c.model)).toEqual([HAIKU, SONNET]);
    expect(recorded()).toEqual([
      expect.objectContaining({ model: HAIKU, outcome: "truncated", escalated: false }),
      expect.objectContaining({ model: SONNET, outcome: "ok", routeReason: "escalation_truncated" }),
    ]);
  });

  it("never shows the preface of a truncated reply as the answer", async () => {
    const cut = fakeRunner([{ text: "Voy a crear tu rutina...", stop: "max_tokens" }]);
    const reply = await runCoachTurn(USER, "me duele la rodilla", { runTools: cut.runTools, env: AUTO_ENV });
    expect(cut.calls).toHaveLength(1);
    expect(reply.reply).toBe(COACH_EMPTY_MESSAGE);
    expect(recorded()).toEqual([expect.objectContaining({ model: SONNET, outcome: "truncated" })]);

    usage.record.mockClear();
    // Data already changed before the cut: no retry, tell the athlete what happened.
    const logCall = { name: "log_workout", input: { performedOn: "2026-12-09", strength: [] } };
    const partial = fakeRunner([{ callTools: [logCall] }, { text: "Registrado. Ahora", stop: "model_context_window_exceeded" }]);
    const after = await runCoachTurn(USER, "hice sentadilla 3x8 con 60 kg", { runTools: partial.runTools, env: AUTO_ENV });
    expect(partial.calls).toHaveLength(1);
    expect(after.reply).toBe(COACH_PARTIAL_MESSAGE);
    expect(recorded()).toEqual([expect.objectContaining({ outcome: "truncated", escalated: false })]);
  });

  it("does not retry after a data-changing tool ran: returns what was done instead", async () => {
    const logCall = { name: "log_workout", input: { performedOn: "2026-12-09", strength: [] } };
    const { runTools, calls } = fakeRunner([{ callTools: [logCall] }, { throw: apiError() }]);
    const result = await runCoachTurn(USER, "hice press de banca 3x10 con 15 kg", { runTools, env: AUTO_ENV });

    expect(calls).toHaveLength(1);
    expect(workouts.log).toHaveBeenCalledTimes(1);
    expect(result.reply).toBe(COACH_PARTIAL_MESSAGE);
    expect(result.achievements).toEqual([expect.objectContaining({ code: "first_workout" })]);
    expect(recorded()).toEqual([expect.objectContaining({ outcome: "error", escalated: false, iterations: 1 })]);
    expect(chat.save).toHaveBeenLastCalledWith(USER.id, "assistant", COACH_PARTIAL_MESSAGE);
  });

  it("does not retry an empty reply after a data-changing tool ran", async () => {
    const logCall = { name: "log_workout", input: { performedOn: "2026-12-09", strength: [] } };
    const { runTools, calls } = fakeRunner([{ callTools: [logCall] }, { text: "" }]);
    const result = await runCoachTurn(USER, "hice sentadilla 3x8 con 60 kg", { runTools, env: AUTO_ENV });
    expect(calls).toHaveLength(1);
    expect(result.reply).toBe(COACH_DONE_MESSAGE);
  });

  it("does not retry rate limits: the error reaches the route", async () => {
    const { runTools, calls } = fakeRunner([{ throw: rateLimit() }]);
    await expect(runCoachTurn(USER, "hola", { runTools, env: AUTO_ENV })).rejects.toBeInstanceOf(Anthropic.RateLimitError);
    expect(calls).toHaveLength(1);
    expect(recorded()).toEqual([expect.objectContaining({ outcome: "unavailable" })]);
  });

  it("never escalates a forced fast mode or a turn that was already smart", async () => {
    const forced = fakeRunner([{ stop: "refusal" }]);
    const env = { COACH_MODEL_MODE: "fast" } as unknown as NodeJS.ProcessEnv;
    expect((await runCoachTurn(USER, "hola", { runTools: forced.runTools, env })).reply).toBe(COACH_REFUSAL_MESSAGE);
    expect(forced.calls).toHaveLength(1);

    const smart = fakeRunner([{ stop: "refusal" }]);
    expect((await runCoachTurn(USER, "me duele la rodilla", { runTools: smart.runTools, env: AUTO_ENV })).reply).toBe(
      COACH_REFUSAL_MESSAGE,
    );
    expect(smart.calls).toHaveLength(1);
  });
});

describe("usage tracking", () => {
  it("writes one row per attempt with tokens and cost summed over every API call", async () => {
    const { runTools } = fakeRunner([
      { callTools: [{ name: "get_active_routine", input: {} }], tokens: [1_200, 80, 9_000, 0] },
      { text: "Hoy toca pierna.", tokens: [300, 150, 10_000, 200] },
    ]);
    await runCoachTurn(USER, "¿qué me toca hoy?", { runTools, env: AUTO_ENV });

    const expectedCost =
      estimateRequestCostUsd(HAIKU, { inputTokens: 1_200, outputTokens: 80, cacheReadInputTokens: 9_000, cacheCreationInputTokens: 0 }) +
      estimateRequestCostUsd(HAIKU, { inputTokens: 300, outputTokens: 150, cacheReadInputTokens: 10_000, cacheCreationInputTokens: 200 });
    expect(usage.record).toHaveBeenCalledTimes(1);
    const row = recorded()[0]!;
    expect(row).toMatchObject({
      userId: USER.id,
      model: HAIKU,
      tier: "fast",
      inputTokens: 1_500,
      outputTokens: 230,
      cacheReadInputTokens: 19_000,
      cacheCreationInputTokens: 200,
      iterations: 2,
    });
    expect(row.estimatedCostUsd).toBeCloseTo(expectedCost, 6);
  });

  it("keeps the reply when recording usage fails", async () => {
    usage.record.mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { runTools } = fakeRunner([{ text: "¡Bien!" }]);
    expect((await runCoachTurn(USER, "hola", { runTools, env: AUTO_ENV })).reply).toBe("¡Bien!");
    spy.mockRestore();
  });

  it("reads per-attempt usage from usage.iterations when a server-side fallback ran", () => {
    const msg = message("claude-sonnet-5", { text: "ok", tokens: [50, 10] });
    msg.usage.iterations = [
      { type: "message", model: SONNET, input_tokens: 1_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null },
      { type: "fallback_message", model: "claude-sonnet-5", input_tokens: 1_000, output_tokens: 200, cache_read_input_tokens: 500, cache_creation_input_tokens: 0, cache_creation: null },
    ] as unknown as Anthropic.Beta.BetaIterationsUsage;
    const { usage: total, costUsd } = messageUsage(msg);
    expect(total).toEqual({ inputTokens: 2_000, outputTokens: 200, cacheReadInputTokens: 500, cacheCreationInputTokens: 0 });
    expect(costUsd).toBeCloseTo(0.002 + (0.002 + 0.002 + 0.0001), 6);
  });
});
