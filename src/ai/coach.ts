import Anthropic from "@anthropic-ai/sdk";
import type { BetaToolRunnerParams } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { brand } from "@/brand";
import { DAY_NAMES_ES, isoDayOfWeek } from "@/domain/dates";
import { addUsage, estimateRequestCostUsd, roundUsd, ZERO_USAGE, type TokenUsage } from "@/domain/coachPricing";
import { COACH_TURN_DEADLINE_MS } from "@/domain/coachQuota";
import { COACH_ONBOARDING_MESSAGE, routeCoachTurn, type CoachRoute, type CoachTier } from "@/domain/coachRouting";
import type { CoachAttemptOutcome } from "@/db/schema";
import { today } from "@/server/clock";
import { getRecentChatMessages, saveChatMessage } from "@/server/coach/chatRepository";
import { getCoachRoutingSignals, recordCoachUsage } from "@/server/coach/usageEvents";
import type { UnlockedAchievement } from "@/server/gamification/service";
import type { AppUser } from "@/server/users/service";
import { coachModelConfig, coachRequestParams } from "./models";
import { COACH_SYSTEM_PROMPT } from "./systemPrompt";
import { createCoachTools, type CoachTurnContext } from "./tools";

const HISTORY_LIMIT = 20;
export const MAX_ITERATIONS = 12;

/** Members (and anyone without the coach) never see configuration details. */
export const COACH_PREMIUM_MESSAGE = `${brand.coachName} es premium y no está activado en tu cuenta. Mientras tanto puedes registrar entrenamientos, crear ejercicios y ver tus recomendaciones desde la app.`;
/** Members who have the coach while the server cannot run it (no credentials): no upsell. */
export const COACH_TEMPORARILY_UNAVAILABLE_MESSAGE = "El coach no está disponible ahora mismo. Inténtalo más tarde.";
/** Admins only: the server has no Claude credentials. */
export const COACH_NOT_CONFIGURED_ADMIN_MESSAGE =
  "Solo lo ven los administradores: el coach no está configurado en este servidor (falta ANTHROPIC_API_KEY). Los socios ven la tarjeta de coach premium.";
export const COACH_REFUSAL_MESSAGE = "Lo siento, no puedo ayudarte con eso. Si quieres, hablemos de tu entrenamiento.";
export const COACH_DONE_MESSAGE = "Listo, procesé tu mensaje. Revisa la app para ver los cambios.";
export const COACH_EMPTY_MESSAGE = "No pude generar una respuesta. ¿Puedes repetirlo?";
export const COACH_PARTIAL_MESSAGE =
  "Guardé los cambios de tu mensaje, pero no pude terminar la respuesta. Revisa la app para ver lo que se registró.";

/**
 * The coach is enabled when an API key / auth token is configured, or when the
 * developer explicitly opts into the local `ant auth login` profile.
 */
export function isCoachEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.ANTHROPIC_API_KEY?.trim() || env.ANTHROPIC_AUTH_TOKEN?.trim() || env.COACH_USE_ANT_PROFILE === "true");
}

export interface CoachReply {
  reply: string;
  achievements: UnlockedAchievement[];
  /** A tool changed the athlete's data this turn (the client then refreshes its cached pages). */
  changed: boolean;
}

/**
 * Starts the tool loop and yields every model message (one per API call). `signal` aborts
 * the loop (and the request in flight) when the turn passes its deadline.
 */
export type CoachToolRunner = (
  params: BetaToolRunnerParams,
  options: { signal: AbortSignal },
) => AsyncIterable<Anthropic.Beta.BetaMessage>;

export interface CoachDeps {
  /** Defaults to the Claude API; tests inject a fake (never the network). */
  runTools?: CoachToolRunner;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  /**
   * Id of the user's message when it is already saved (server/coach/usage.ts
   * reserveCoachTurn saves it to take the daily slot): it is not saved again and is left
   * out of the history, since it is sent as the current turn.
   */
  userMessageId?: string;
  /** Hard deadline of the whole turn (both attempts); defaults to COACH_TURN_DEADLINE_MS. */
  deadlineMs?: number;
}

function claudeToolRunner(): CoachToolRunner {
  const client = new Anthropic();
  return (params, { signal }) => client.beta.messages.toolRunner({ ...params, stream: false }, { signal });
}

function contextualize(message: string): string {
  const date = today();
  return `[Contexto de la app — hoy es ${DAY_NAMES_ES[isoDayOfWeek(date)]} ${date}]\n\n${message}`;
}

/** Recent transcript as plain text turns (memory lives in the DB, accessed via tools). */
async function buildMessages(userId: string, userMessage: string, savedId?: string): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const history = (await getRecentChatMessages(userId, HISTORY_LIMIT + (savedId ? 1 : 0)))
    .filter((m) => m.id !== savedId)
    .slice(-HISTORY_LIMIT);
  const messages: Anthropic.Beta.BetaMessageParam[] = history
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));
  while (messages[0]?.role === "assistant") messages.shift();
  messages.push({ role: "user", content: contextualize(userMessage) });
  return messages;
}

const n = (v: number | null | undefined) => v ?? 0;

/**
 * Tokens and estimated cost of one API call. With a server-side refusal fallback the
 * top-level usage covers only the attempt that answered, so `usage.iterations` (one
 * entry per sampling attempt, each priced at the model that ran it) wins when present.
 */
export function messageUsage(message: Anthropic.Beta.BetaMessage): { usage: TokenUsage; costUsd: number } {
  const entries = (message.usage.iterations ?? []).filter((it) => it.type === "message" || it.type === "fallback_message");
  const parts =
    entries.length > 0
      ? entries.map((it) => ({
          model: ("model" in it && it.model) || message.model,
          usage: {
            inputTokens: n(it.input_tokens),
            outputTokens: n(it.output_tokens),
            cacheReadInputTokens: n(it.cache_read_input_tokens),
            cacheCreationInputTokens: n(it.cache_creation_input_tokens),
          },
        }))
      : [
          {
            model: message.model,
            usage: {
              inputTokens: n(message.usage.input_tokens),
              outputTokens: n(message.usage.output_tokens),
              cacheReadInputTokens: n(message.usage.cache_read_input_tokens),
              cacheCreationInputTokens: n(message.usage.cache_creation_input_tokens),
            },
          },
        ];
  return {
    usage: parts.reduce((sum, p) => addUsage(sum, p.usage), ZERO_USAGE),
    costUsd: roundUsd(parts.reduce((sum, p) => sum + estimateRequestCostUsd(String(p.model), p.usage), 0)),
  };
}

function replyText(message: Anthropic.Beta.BetaMessage | undefined): string {
  if (!message) return "";
  return message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n\n")
    .trim();
}

/** Rate limits and bad credentials: another model would not help. */
function isUnavailableError(error: unknown): boolean {
  return (
    error instanceof Anthropic.RateLimitError ||
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
  );
}

interface Attempt {
  tier: CoachTier;
  model: string;
  outcome: CoachAttemptOutcome;
  text: string;
  usage: TokenUsage;
  costUsd: number;
  iterations: number;
  error?: unknown;
}

/**
 * Whether a failed attempt may be retried once on the smart model: refusals, empty
 * replies, the iteration cap, a reply cut off by max_tokens / the context window and API
 * errors other than rate limits / auth (those are "unavailable"). Bugs in our own code
 * are not retried.
 */
function isRetryable(attempt: Attempt): boolean {
  if (attempt.outcome === "error") return attempt.error instanceof Anthropic.APIError;
  return (
    attempt.outcome === "refusal" ||
    attempt.outcome === "empty" ||
    attempt.outcome === "max_iterations" ||
    attempt.outcome === "truncated"
  );
}

async function runAttempt(
  runTools: CoachToolRunner,
  tier: CoachTier,
  model: string,
  ctx: CoachTurnContext,
  messages: Anthropic.Beta.BetaMessageParam[],
  signal: AbortSignal,
): Promise<Attempt> {
  const attempt: Attempt = { tier, model, outcome: "error", text: "", usage: ZERO_USAGE, costUsd: 0, iterations: 0 };
  let final: Anthropic.Beta.BetaMessage | undefined;
  try {
    const runner = runTools({
      ...coachRequestParams(model, tier),
      // One static block shared by both models: tools + system are cached per model.
      system: [{ type: "text", text: COACH_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      // Automatic caching of the growing tail (history + tool results), so every tool-loop
      // iteration after the first reads the conversation from cache instead of paying the
      // full input rate again. Uses 2 of the 4 breakpoints together with the system one.
      cache_control: { type: "ephemeral" },
      tools: createCoachTools(ctx),
      messages,
      max_iterations: MAX_ITERATIONS,
    }, { signal });
    for await (const message of runner) {
      final = message;
      attempt.iterations += 1;
      const { usage, costUsd } = messageUsage(message);
      attempt.usage = addUsage(attempt.usage, usage);
      attempt.costUsd = roundUsd(attempt.costUsd + costUsd);
    }
  } catch (error) {
    attempt.error = error;
    attempt.outcome = isUnavailableError(error) ? "unavailable" : "error";
    return attempt;
  }
  attempt.text = replyText(final);
  if (!final) attempt.outcome = "error";
  else if (final.stop_reason === "refusal") attempt.outcome = "refusal";
  else if (final.stop_reason === "tool_use" && attempt.iterations >= MAX_ITERATIONS) attempt.outcome = "max_iterations";
  // The runner stops on these without running the (possibly cut-off) tool call, so any
  // text is only a preface ("Voy a crear tu rutina…"), never a complete reply.
  else if (final.stop_reason === "max_tokens" || final.stop_reason === "model_context_window_exceeded") attempt.outcome = "truncated";
  else if (!attempt.text) attempt.outcome = "empty";
  else attempt.outcome = "ok";
  return attempt;
}

async function record(userId: string, route: CoachRoute, attempt: Attempt, escalatedFrom: CoachAttemptOutcome | null) {
  try {
    await recordCoachUsage({
      userId,
      model: attempt.model,
      tier: attempt.tier,
      routeReason: escalatedFrom ? `escalation_${escalatedFrom}` : route.reason,
      escalated: escalatedFrom !== null,
      outcome: attempt.outcome,
      ...attempt.usage,
      iterations: attempt.iterations,
      estimatedCostUsd: attempt.costUsd,
    });
  } catch (error) {
    // Cost tracking must never cost the athlete their reply.
    console.error("[coach] could not record usage", error);
  }
}

/**
 * Runs one coach turn for `user` (from the session): routes it to the fast or the smart
 * model, persists the user message once, runs the tool loop with tools bound to that
 * user, retries once on the smart model when a fast attempt failed without changing any
 * data, records usage per attempt and persists the reply.
 */
export async function runCoachTurn(
  user: Pick<AppUser, "id" | "isAdmin">,
  userMessage: string,
  deps: CoachDeps = {},
): Promise<CoachReply> {
  const config = coachModelConfig(deps.env);
  const runTools = deps.runTools ?? claudeToolRunner();

  const [messages, signals] = await Promise.all([
    buildMessages(user.id, userMessage, deps.userMessageId),
    getCoachRoutingSignals(user.id, deps.now?.() ?? new Date()),
  ]);
  const route = routeCoachTurn({
    message: userMessage,
    isOnboardingStart: userMessage.trim() === COACH_ONBOARDING_MESSAGE,
    recentFailures: signals.recentFailures,
    previousTier: signals.previousTier,
    previousReason: signals.previousReason,
    mode: config.mode,
  });
  if (!deps.userMessageId) await saveChatMessage(user.id, "user", userMessage);

  const ctx: CoachTurnContext = { userId: user.id, isAdmin: user.isAdmin, unlocked: [], mutations: [] };
  // One deadline for the whole turn, so it always ends before the one-turn guard
  // (TURN_IN_FLIGHT_MS) lets another turn start without counting this one's spend.
  const signal = AbortSignal.timeout(deps.deadlineMs ?? COACH_TURN_DEADLINE_MS);
  let attempt = await runAttempt(runTools, route.tier, config.models[route.tier], ctx, messages, signal);
  await record(user.id, route, attempt, null);

  // Escalate once: only from an automatic fast route, and only when no tool changed data
  // (re-running a turn that already logged a workout would log it twice).
  if (route.tier === "fast" && config.mode === "auto" && isRetryable(attempt) && ctx.mutations.length === 0 && !signal.aborted) {
    const failed = attempt.outcome;
    if (attempt.error) console.warn("[coach] fast attempt failed, retrying on the smart model", attempt.error);
    attempt = await runAttempt(runTools, "smart", config.models.smart, ctx, messages, signal);
    await record(user.id, route, attempt, failed);
  }

  let reply: string;
  switch (attempt.outcome) {
    case "ok":
      reply = attempt.text;
      break;
    case "refusal":
      reply = COACH_REFUSAL_MESSAGE;
      break;
    case "empty":
    case "max_iterations":
      reply = attempt.text || (ctx.mutations.length > 0 || ctx.unlocked.length > 0 ? COACH_DONE_MESSAGE : COACH_EMPTY_MESSAGE);
      break;
    case "truncated":
      reply = ctx.mutations.length > 0 || ctx.unlocked.length > 0 ? COACH_PARTIAL_MESSAGE : COACH_EMPTY_MESSAGE;
      break;
    case "error":
    case "unavailable":
      // Data already changed: tell the athlete instead of failing the whole turn.
      if (ctx.mutations.length === 0) throw attempt.error;
      reply = COACH_PARTIAL_MESSAGE;
      break;
  }

  await saveChatMessage(user.id, "assistant", reply);
  return { reply, achievements: ctx.unlocked, changed: ctx.mutations.length > 0 };
}

/** Maps SDK errors to a friendly Spanish message (configuration details only for admins). */
export function coachErrorMessage(error: unknown, viewer: { isAdmin: boolean } = { isAdmin: false }): string {
  if (error instanceof Anthropic.AuthenticationError) {
    if (viewer.isAdmin) return "Solo lo ven los administradores: la clave de la API de Claude no es válida. Revisa ANTHROPIC_API_KEY.";
    console.error("[coach] Claude rejected the API key");
    return "El coach no está disponible ahora mismo. Inténtalo de nuevo en unos minutos.";
  }
  if (error instanceof Anthropic.APIUserAbortError) {
    // The turn passed its deadline (COACH_TURN_DEADLINE_MS).
    return "El coach tardó demasiado en responder. Inténtalo de nuevo con un mensaje más corto.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "El coach está recibiendo demasiadas peticiones. Espera un momento y vuelve a intentarlo.";
  }
  if (error instanceof Anthropic.APIError) {
    return "El coach no está disponible ahora mismo. Inténtalo de nuevo en unos minutos.";
  }
  console.error("[coach]", error);
  return "Algo salió mal hablando con el coach. Inténtalo de nuevo.";
}
