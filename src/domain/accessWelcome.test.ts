import { describe, expect, it } from "vitest";
import { ACCESS_PUSH_MAX_AGE_MS, accessWelcomePush, welcomeCopy } from "./accessWelcome";
import { allowsKind, DEFAULT_PUSH_PREFERENCES, isScheduledPushKind, pushPayload, respectsQuietHours } from "./push";

const now = new Date("2026-12-14T11:00:00Z");
const scan = (secondsAgo: number, outcome: "granted" | "denied" = "granted") => ({
  id: "evt-1",
  occurredAt: new Date(now.getTime() - secondsAgo * 1000).toISOString(),
  outcome,
});

describe("accessWelcomePush", () => {
  it("greets a fresh granted scan with the overlay's words, once per event", () => {
    expect(accessWelcomePush("Ana", scan(5), now)).toEqual({
      kind: "access",
      dedupeKey: "access:evt-1",
      tag: "access-welcome",
      title: "¡Hola, Ana!",
      body: welcomeCopy("Ana").line,
      url: "/",
    });
    expect(accessWelcomePush(null, scan(5), now)?.title).toBe("¡Hola!");
  });

  it("sends nothing for a denial, an old scan or an unreadable time", () => {
    expect(accessWelcomePush("Ana", scan(5, "denied"), now)).toBeNull();
    expect(accessWelcomePush("Ana", scan(ACCESS_PUSH_MAX_AGE_MS / 1000 + 1), now)).toBeNull();
    expect(accessWelcomePush("Ana", { ...scan(5), occurredAt: "nope" }, now)).toBeNull();
    expect(accessWelcomePush("Ana", { ...scan(5), id: "" }, now)).toBeNull();
  });

  it("tolerates TNT's clock running a little ahead, not far ahead", () => {
    expect(accessWelcomePush("Ana", scan(-30), now)).not.toBeNull();
    expect(accessWelcomePush("Ana", scan(-120), now)).toBeNull();
  });

  it("never says Bienvenido/Bienvenida nor carries TNT data (the event id) in the payload", () => {
    const payload = pushPayload(accessWelcomePush("Ana", { ...scan(5), id: "att_secret_42" }, now)!);
    expect(payload).not.toMatch(/Bienvenid[oa]/);
    expect(payload).not.toContain("att_secret_42");
    expect(JSON.parse(payload)).toEqual({ title: "¡Hola, Ana!", body: welcomeCopy("Ana").line, url: "/", tag: "access-welcome" });
  });
});

describe("the access push kind", () => {
  it("is always on, outside the daily cap and the only one sent in the quiet hours", () => {
    expect(allowsKind({ ...DEFAULT_PUSH_PREFERENCES, social: false, motivation: false }, "access")).toBe(true);
    expect(isScheduledPushKind("access")).toBe(false);
    expect(respectsQuietHours("access")).toBe(false);
    expect(respectsQuietHours("promotions")).toBe(true);
    expect(respectsQuietHours("training_reminder")).toBe(true);
  });
});
