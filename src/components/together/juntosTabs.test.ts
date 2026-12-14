import { describe, expect, it } from "vitest";
import { friendRowSubtitle, friendStatusText, parseJuntosTab, rankingScopeHref } from "./juntosTabs";

describe("parseJuntosTab", () => {
  it("opens the friends tab only for ?tab=amigos", () => {
    expect(parseJuntosTab("amigos")).toBe("amigos");
    expect(parseJuntosTab(["amigos", "entrenar"])).toBe("amigos");
  });

  it("falls back to the training tab", () => {
    expect(parseJuntosTab(undefined)).toBe("entrenar");
    expect(parseJuntosTab("")).toBe("entrenar");
    expect(parseJuntosTab("ranking")).toBe("entrenar");
    expect(parseJuntosTab([])).toBe("entrenar");
  });
});

describe("friendStatusText", () => {
  it("prefers trained, then the agreed session, then the routine day", () => {
    expect(friendStatusText({ trained: true, sessionTime: "19:00", dayTitle: "Pierna" })).toBe("ya entrenó hoy");
    expect(friendStatusText({ trained: false, sessionTime: "19:00", dayTitle: "Pierna" })).toBe("entrenan juntos a las 19:00");
    expect(friendStatusText({ trained: false, sessionTime: null, dayTitle: "Pierna" })).toBe("toca Pierna");
    expect(friendStatusText({ trained: false, sessionTime: null, dayTitle: null })).toBe("");
  });
});

describe("friendRowSubtitle", () => {
  it("shows the username under a name, plus today's status", () => {
    expect(friendRowSubtitle({ name: "Ana", username: "ana" }, { trained: true, sessionTime: null, dayTitle: null })).toBe(
      "@ana · Ya entrenó hoy",
    );
    expect(friendRowSubtitle({ name: "Ana", username: "ana" })).toBe("@ana");
  });

  it("skips the username when it is already the title", () => {
    expect(friendRowSubtitle({ name: null, username: "ana" }, { trained: false, sessionTime: null, dayTitle: "Pierna" })).toBe(
      "Toca Pierna",
    );
    expect(friendRowSubtitle({ name: "  ", username: "ana" })).toBeUndefined();
  });
});

describe("rankingScopeHref", () => {
  it("amigos needs no param; sede and global add ?ranking=; all jump to the ranking", () => {
    expect(rankingScopeHref("amigos")).toBe("/juntos#ranking");
    expect(rankingScopeHref("sede")).toBe("/juntos?ranking=sede#ranking");
  });

  it("keeps the tab param", () => {
    expect(rankingScopeHref("global", "entrenar")).toBe("/juntos?tab=entrenar&ranking=global#ranking");
    expect(rankingScopeHref("amigos", ["entrenar", "amigos"])).toBe("/juntos?tab=entrenar#ranking");
    expect(rankingScopeHref("global", [])).toBe("/juntos?ranking=global#ranking");
  });
});
