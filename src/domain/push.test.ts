import { describe, expect, it } from "vitest";
import {
  allowsKind,
  ALWAYS_ON_PUSH_KINDS,
  DEFAULT_PUSH_PREFERENCES,
  isQuietHours,
  isScheduledPushKind,
  isValidMorningTime,
  MORNING_TIME_OPTIONS,
  PUSH_BODY_MAX,
  PUSH_KINDS,
  PUSH_PREFERENCE_LABELS,
  PUSH_TITLE_MAX,
  pushPayload,
  safePushUrl,
} from "./push";
import { MOTIVATION_PHRASES, motivationPhrase, stableHash } from "./motivation";

describe("quiet hours", () => {
  it("cover 21:00 to 07:00 (app time zone)", () => {
    for (const t of ["21:00", "22:30", "23:59", "00:00", "03:00", "06:59"]) expect(isQuietHours(t)).toBe(true);
    for (const t of ["07:00", "12:00", "18:00", "20:59"]) expect(isQuietHours(t)).toBe(false);
  });
});

describe("preferences", () => {
  it("are all on by default with a 07:00 morning reminder", () => {
    for (const kind of PUSH_KINDS) expect(allowsKind(DEFAULT_PUSH_PREFERENCES, kind)).toBe(true);
    expect(DEFAULT_PUSH_PREFERENCES.morningTime).toBe("07:00");
  });

  it("map each kind to its own switch", () => {
    expect(allowsKind({ ...DEFAULT_PUSH_PREFERENCES, social: false }, "social")).toBe(false);
    expect(allowsKind({ ...DEFAULT_PUSH_PREFERENCES, social: false }, "promotions")).toBe(true);
  });

  it("always allow gym promotions and events, even when an old row stored them as off", () => {
    const everythingOff = { trainingReminder: false, streakRisk: false, weeklyGoal: false, social: false, motivation: false, morningTime: "07:00" };
    expect(allowsKind(everythingOff, "promotions")).toBe(true);
    // A stale `promotions: false` from before the switch was removed changes nothing.
    expect(allowsKind({ ...everythingOff, promotions: false } as typeof everythingOff, "promotions")).toBe(true);
    expect(ALWAYS_ON_PUSH_KINDS).toEqual(["promotions", "access"]);
    expect(Object.keys(DEFAULT_PUSH_PREFERENCES)).not.toContain("promotions");
  });

  it("label every switch once, with no switch for promotions", () => {
    const keys = PUSH_PREFERENCE_LABELS.map((l) => l.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(["trainingReminder", "streakRisk", "weeklyGoal", "social", "motivation"]);
    expect(PUSH_PREFERENCE_LABELS.map((l) => l.label)).not.toContain("Promociones y eventos");
  });

  it("have no monthly ranking push (removed): no kind, no switch, no label", () => {
    expect(PUSH_KINDS as readonly string[]).not.toContain("monthly_results");
    expect(Object.keys(DEFAULT_PUSH_PREFERENCES)).not.toContain("monthlyResults");
    expect(PUSH_PREFERENCE_LABELS.map((l) => l.label)).not.toContain("Resultados del mes");
  });

  it("only count reminders, not social pushes or campaigns, as scheduled", () => {
    expect(isScheduledPushKind("training_reminder")).toBe(true);
    expect(isScheduledPushKind("motivation")).toBe(true);
    expect(isScheduledPushKind("social")).toBe(false);
    expect(isScheduledPushKind("promotions")).toBe(false);
  });
});

describe("morning time", () => {
  it("accepts HH:MM between 07:00 and 12:00 in steps of 5 minutes", () => {
    for (const t of ["07:00", "07:05", "09:30", "12:00"]) expect(isValidMorningTime(t)).toBe(true);
    for (const t of ["06:55", "12:05", "7:00", "07:03", "25:00", "", null, 700]) expect(isValidMorningTime(t)).toBe(false);
  });

  it("offers every half hour of the allowed range", () => {
    expect(MORNING_TIME_OPTIONS[0]).toBe("07:00");
    expect(MORNING_TIME_OPTIONS.at(-1)).toBe("12:00");
    expect(MORNING_TIME_OPTIONS.every(isValidMorningTime)).toBe(true);
  });
});

describe("pushPayload", () => {
  it("carries title, body, url and a tag per kind and key", () => {
    const json = JSON.parse(pushPayload({ kind: "social", dedupeKey: "n1", title: "Nuevo reto", body: "Ana te reta.", url: "/juntos#retos" }));
    expect(json).toEqual({ title: "Nuevo reto", body: "Ana te reta.", url: "/juntos#retos", tag: "social:n1" });
  });

  it("clips long text and flattens whitespace", () => {
    const json = JSON.parse(
      pushPayload({ kind: "promotions", dedupeKey: "c", title: "x".repeat(200), body: `a\n\n${"y".repeat(400)}`, url: "/" }),
    );
    expect(json.title).toHaveLength(PUSH_TITLE_MAX);
    expect(json.title.endsWith("…")).toBe(true);
    expect(json.body.length).toBeLessThanOrEqual(PUSH_BODY_MAX);
    expect(json.body.startsWith("a y")).toBe(true);
  });

  it("only links inside the app", () => {
    expect(safePushUrl("/rutina#propuestas")).toBe("/rutina#propuestas");
    expect(safePushUrl("/juntos?ranking=sede")).toBe("/juntos?ranking=sede");
    for (const bad of ["https://example.com", "//example.com", "javascript:alert(1)", "/\\example.com", "rutina", "/a b"]) {
      expect(safePushUrl(bad)).toBe("/");
    }
  });
});

describe("motivation phrases", () => {
  it("has about thirty short phrases, all different", () => {
    expect(MOTIVATION_PHRASES.length).toBeGreaterThanOrEqual(28);
    expect(new Set(MOTIVATION_PHRASES).size).toBe(MOTIVATION_PHRASES.length);
    for (const p of MOTIVATION_PHRASES) expect(p.length).toBeLessThanOrEqual(80);
  });

  it("never talks about weight or bodies, nor uses words the app avoids", () => {
    const banned = /\b(peso|kilos?|gord|flac|grasa|dieta|calor[ií]as|coger|m[oó]vil|apetece|vale|pulsa|introduc|coste|caduc|tumbad|comba|añad)/i;
    for (const p of MOTIVATION_PHRASES) expect(p).not.toMatch(banned);
  });

  it("picks a stable phrase per person and week", () => {
    expect(motivationPhrase("u1", "2026-12-14")).toBe(motivationPhrase("u1", "2026-12-14"));
    const weeks = new Set(Array.from({ length: 12 }, (_, i) => motivationPhrase("u1", `2026-${String(i + 1).padStart(2, "0")}-01`)));
    expect(weeks.size).toBeGreaterThan(1);
    expect(stableHash("abc")).toBe(stableHash("abc"));
  });
});
