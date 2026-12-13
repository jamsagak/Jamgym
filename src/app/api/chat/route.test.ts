import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { COACH_NOT_CONFIGURED_ADMIN_MESSAGE, COACH_PREMIUM_MESSAGE, COACH_TEMPORARILY_UNAVAILABLE_MESSAGE, isCoachEnabled } from "@/ai/coach";
import type { AppUser } from "@/server/users/service";

// The route reads the user from the session; tests swap in a fake current user.
// `blocked`: the membership gate refuses the session user (see users/currentUser.ts).
const current = vi.hoisted(() => ({ user: null as AppUser | null, blocked: false }));
vi.mock("@/server/users/currentUser", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireApiUser: async () => {
      if (!current.user) return { response: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
      if (current.blocked) return { response: NextResponse.json({ error: "membership_inactive", reason: "expired" }, { status: 403 }) };
      return { user: current.user };
    },
  };
});
const access = vi.hoisted(() => ({ reserve: vi.fn() }));
vi.mock("@/server/coach/usage", () => ({ reserveCoachTurn: access.reserve }));
const chat = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/server/coach/chatRepository", () => ({ saveChatMessage: chat.save, getRecentChatMessages: vi.fn() }));
const coachTurn = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("@/ai/coach", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ai/coach")>()),
  runCoachTurn: coachTurn.run,
}));

const { POST } = await import("./route");

const KEYS = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "COACH_USE_ANT_PROFILE"] as const;
const USER: AppUser = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Ana",
  email: "ana@example.com",
  image: null,
  username: "ana",
  isOwner: false,
  isAdmin: false,
  coachAccess: "granted" as const,
};
const post = (body: string) => POST(new Request("http://localhost/api/chat", { method: "POST", body }));

describe("POST /api/chat", () => {
  beforeEach(() => {
    for (const key of KEYS) vi.stubEnv(key, "");
    current.user = USER;
    current.blocked = false;
    access.reserve.mockReset();
    chat.save.mockReset().mockResolvedValue({});
    coachTurn.run.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("answers 401 without a signed-in user", async () => {
    current.user = null;
    const res = await post(JSON.stringify({ message: "hola" }));
    expect(res.status).toBe(401);
  });

  it("refuses a member whose membership is not current (403) before anything else", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    current.blocked = true;
    const res = await post(JSON.stringify({ message: "hola" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "membership_inactive", reason: "expired" });
    expect(access.reserve).not.toHaveBeenCalled();
    expect(coachTurn.run).not.toHaveBeenCalled();
  });

  it("without credentials tells members the coach is premium, never the configuration, and never calls the API", async () => {
    current.user = { ...USER, coachAccess: "enabled" };
    const res = await post(JSON.stringify({ message: "hola" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { reply: string };
    expect(body).toEqual({ reply: COACH_PREMIUM_MESSAGE, achievements: [], aiEnabled: false });
    expect(body.reply).not.toMatch(/ANTHROPIC|API|configur/i);
    expect(access.reserve).not.toHaveBeenCalled();
    expect(coachTurn.run).not.toHaveBeenCalled();
  });

  it("without credentials tells members who have the coach it is unavailable, never the upsell (UX-6)", async () => {
    const res = await post(JSON.stringify({ message: "hola" }));
    const body = (await res.json()) as { reply: string };
    expect(body).toEqual({ reply: COACH_TEMPORARILY_UNAVAILABLE_MESSAGE, achievements: [], aiEnabled: false });
    expect(body.reply).not.toMatch(/premium|recepción|ANTHROPIC|configur/i);
    expect(coachTurn.run).not.toHaveBeenCalled();
  });

  it("without credentials tells admins what is missing", async () => {
    current.user = { ...USER, isAdmin: true };
    const res = await post(JSON.stringify({ message: "hola" }));
    expect(await res.json()).toEqual({ reply: COACH_NOT_CONFIGURED_ADMIN_MESSAGE, achievements: [], aiEnabled: false });
  });

  it("rejects an invalid body", async () => {
    const res = await post("{}");
    expect(res.status).toBe(400);
  });

  it("stops at the daily limit / disabled coach before calling Claude", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    access.reserve.mockResolvedValue({ allowed: false, reason: "limit", message: "Llegaste al límite" });
    const res = await post(JSON.stringify({ message: "hola" }));
    expect(await res.json()).toMatchObject({ reply: "Llegaste al límite", limited: "limit" });
    expect(access.reserve).toHaveBeenCalledWith(USER, "hola");
    expect(coachTurn.run).not.toHaveBeenCalled();
  });

  it("runs the turn for the session user, never one from the body", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    access.reserve.mockResolvedValue({ allowed: true, remaining: 10, messageId: "msg-1" });
    coachTurn.run.mockResolvedValue({ reply: "¡Bien!", achievements: [] });
    const res = await post(JSON.stringify({ message: "hola", userId: "someone-else" }));
    expect(await res.json()).toMatchObject({ reply: "¡Bien!", aiEnabled: true });
    // The reservation already saved the message: the turn must not save it again.
    expect(coachTurn.run).toHaveBeenCalledWith(USER, "hola", { userMessageId: "msg-1" });
  });

  it("a failed turn gets a reply saved (so it no longer counts as running) without configuration details", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    access.reserve.mockResolvedValue({ allowed: true, remaining: 10, messageId: "msg-1" });
    coachTurn.run.mockRejectedValue(
      new Anthropic.AuthenticationError(401, { type: "error", error: { type: "authentication_error", message: "bad" } }, "bad", new Headers()),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post(JSON.stringify({ message: "hola" }));
    const body = (await res.json()) as { reply: string; error: boolean };
    expect(body.error).toBe(true);
    expect(body.reply).not.toMatch(/ANTHROPIC|clave/i);
    expect(chat.save).toHaveBeenCalledWith(USER.id, "assistant", body.reply);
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
