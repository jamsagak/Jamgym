import Anthropic from "@anthropic-ai/sdk";
import { DAY_NAMES_ES, isoDayOfWeek } from "@/domain/dates";
import { today } from "@/server/clock";
import { getRecentChatMessages, saveChatMessage } from "@/server/coach/chatRepository";
import type { UnlockedAchievement } from "@/server/gamification/service";
import type { AppUser } from "@/server/users/service";
import { COACH_SYSTEM_PROMPT } from "./systemPrompt";
import { createCoachTools, type CoachTurnContext } from "./tools";

export const COACH_MODEL = "claude-opus-5-5";
const HISTORY_LIMIT = 20;
const MAX_ITERATIONS = 12;

export const COACH_DISABLED_MESSAGE =
  "El coach con IA no está activado todavía: falta configurar ANTHROPIC_API_KEY en el servidor. Mientras tanto puedes registrar entrenamientos, crear ejercicios y ver tus recomendaciones desde la app.";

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
}

function contextualize(message: string): string {
  const date = today();
  return `[Contexto de la app — hoy es ${DAY_NAMES_ES[isoDayOfWeek(date)]} ${date}]\n\n${message}`;
}

/** Recent transcript as plain text turns (memory lives in the DB, accessed via tools). */
async function buildMessages(userId: string, userMessage: string): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const history = await getRecentChatMessages(userId, HISTORY_LIMIT);
  const messages: Anthropic.Beta.BetaMessageParam[] = history
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));
  while (messages[0]?.role === "assistant") messages.shift();
  messages.push({ role: "user", content: contextualize(userMessage) });
  return messages;
}

/**
 * Runs one coach turn for `user` (from the session): persists the user message, runs the
 * tool loop with tools bound to that user, persists the reply.
 */
export async function runCoachTurn(user: Pick<AppUser, "id" | "isAdmin">, userMessage: string): Promise<CoachReply> {
  const messages = await buildMessages(user.id, userMessage);
  await saveChatMessage(user.id, "user", userMessage);

  const ctx: CoachTurnContext = { userId: user.id, isAdmin: user.isAdmin, unlocked: [] };
  const client = new Anthropic();
  const final = await client.beta.messages.toolRunner({
    model: COACH_MODEL,
    max_tokens: 16000,
    output_config: { effort: "medium" },
    // Server-side refusal fallback: a policy decline is retried on Anthropic's
    // recommended model inside the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: COACH_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    tools: createCoachTools(ctx),
    messages,
    max_iterations: MAX_ITERATIONS,
  });

  let reply: string;
  if (final.stop_reason === "refusal") {
    reply = "Lo siento, no puedo ayudarte con eso. Si quieres, hablemos de tu entrenamiento.";
  } else {
    reply = final.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n\n")
      .trim();
    if (!reply) {
      reply =
        ctx.unlocked.length > 0 || final.stop_reason === "tool_use"
          ? "Listo, he procesado tu mensaje. Revisa la app para ver los cambios."
          : "No he podido generar una respuesta. ¿Puedes repetirlo?";
    }
  }

  await saveChatMessage(user.id, "assistant", reply);
  return { reply, achievements: ctx.unlocked };
}

/** Maps SDK errors to a friendly Spanish message. */
export function coachErrorMessage(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return "La clave de la API de Claude no es válida. Revisa ANTHROPIC_API_KEY.";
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
