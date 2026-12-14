import { describe, expect, it } from "vitest";
import { friendRowSubtitle, friendStatusText, parseJuntosTab, rankingPeriodHref } from "./juntosTabs";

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

describe("rankingPeriodHref", () => {
  it("the week needs no param; the month adds ?ranking=mes; both jump to the ranking", () => {
    expect(rankingPeriodHref("semana")).toBe("/juntos#ranking");
    expect(rankingPeriodHref("mes")).toBe("/juntos?ranking=mes#ranking");
  });

  it("keeps the tab param", () => {
    expect(rankingPeriodHref("mes", "entrenar")).toBe("/juntos?tab=entrenar&ranking=mes#ranking");
    expect(rankingPeriodHref("semana", ["entrenar", "amigos"])).toBe("/juntos?tab=entrenar#ranking");
    expect(rankingPeriodHref("mes", [])).toBe("/juntos?ranking=mes#ranking");
  });
});
