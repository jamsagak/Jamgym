import { describe, expect, it } from "vitest";
import {
  ACCESS_POLL_INTERVAL_MS,
  ACCESS_WATCH_LIMIT_MS,
  firstNameOf,
  INITIAL_WATCH_STATE,
  isRetryableStatus,
  nextWatchStep,
  parseAccessAnswer,
  type AccessAnswer,
  type WatchedAccessEvent,
  type WatchState,
} from "./accessWatch";

const event = (id: string, occurredAt: string, extra: Partial<WatchedAccessEvent> = {}): WatchedAccessEvent => ({
  id,
  occurredAt,
  outcome: "granted",
  reason: null,
  gymName: "Sede Demo Centro",
  ...extra,
});
const answer = (e: WatchedAccessEvent | null, supported = true): AccessAnswer => ({ supported, event: e });

/** Runs a sequence of answers and returns the first non-continue step (or the final state). */
function run(answers: AccessAnswer[]) {
  let state: WatchState = INITIAL_WATCH_STATE;
  for (const a of answers) {
    const step = nextWatchStep(state, a);
    if (step.kind !== "continue") return step;
    state = step.state;
  }
  return { kind: "continue" as const, state };
}

describe("access welcome poll", () => {
  it("polls every 2.5 s for at most 10 minutes", () => {
    expect(ACCESS_POLL_INTERVAL_MS).toBe(2_500);
    expect(ACCESS_WATCH_LIMIT_MS).toBe(600_000);
  });

  it("the first answer is the baseline: an event already there never opens the welcome", () => {
    const old = event("att_1", "2026-12-12T07:00:00-05:00");
    expect(run([answer(old)])).toEqual({ kind: "continue", state: { baselineSet: true, baseline: { id: "att_1", occurredAt: old.occurredAt } } });
    expect(run([answer(old), answer(old), answer(old)]).kind).toBe("continue");
    expect(run([answer(null), answer(null)])).toEqual({ kind: "continue", state: { baselineSet: true, baseline: null } });
  });

  it("a different, newer event id opens it (granted or denied)", () => {
    const old = event("att_1", "2026-12-12T07:00:00-05:00");
    const fresh = event("att_2", "2026-12-12T07:42:00-05:00");
    expect(run([answer(old), answer(old), answer(fresh)])).toEqual({ kind: "show", event: fresh });
    const denied = event("den_9", "2026-12-12T12:42:30Z", { outcome: "denied", reason: "Tu membresía está congelada." });
    expect(run([answer(old), answer(denied)])).toEqual({ kind: "show", event: denied });
    // No event at first, then one: it is new.
    expect(run([answer(null), answer(fresh)])).toEqual({ kind: "show", event: fresh });
  });

  it("an older event with another id (the baseline was voided) is not a new arrival; offsets are compared as instants", () => {
    const base = event("att_5", "2026-12-12T12:40:00Z");
    expect(run([answer(base), answer(event("att_4", "2026-12-12T07:10:00-05:00"))]).kind).toBe("continue");
    // Same instant written with another offset: not older, so a different id shows.
    expect(run([answer(base), answer(event("den_6", "2026-12-12T07:40:00-05:00", { outcome: "denied" }))]).kind).toBe("show");
  });

  it("unsupported stops at once, even before a baseline", () => {
    expect(run([answer(null, false)])).toEqual({ kind: "stop" });
    expect(run([answer(event("att_1", "2026-12-12T07:00:00-05:00")), answer(null, false)])).toEqual({ kind: "stop" });
  });

  it("keeps polling through 429/502/503/504 and stops on anything else (401, 403, 404, 500)", () => {
    for (const status of [429, 502, 503, 504]) expect(isRetryableStatus(status)).toBe(true);
    for (const status of [400, 401, 403, 404, 500]) expect(isRetryableStatus(status)).toBe(false);
  });
});

describe("parseAccessAnswer", () => {
  it("accepts the endpoint's body", () => {
    expect(parseAccessAnswer({ supported: false, event: null })).toEqual({ supported: false, event: null });
    expect(parseAccessAnswer({ supported: true, event: null })).toEqual({ supported: true, event: null });
    const e = { id: "den_1", occurredAt: "2026-12-12T07:42:00-05:00", outcome: "denied", reason: "Tu membresía está congelada.", gymName: null };
    expect(parseAccessAnswer({ supported: true, event: e })).toEqual({ supported: true, event: e });
  });

  it("drops a reason on granted events and anything outside the contract", () => {
    const e = { id: "att_1", occurredAt: "2026-12-12T07:42:00-05:00", outcome: "granted", reason: "x", gymName: "Sede", qrPayload: "TNT0001" };
    expect(parseAccessAnswer({ supported: true, event: e })).toEqual({
      supported: true,
      event: { id: "att_1", occurredAt: "2026-12-12T07:42:00-05:00", outcome: "granted", reason: null, gymName: "Sede" },
    });
  });

  it("rejects malformed bodies (treated like a failed poll)", () => {
    const ok = { id: "att_1", occurredAt: "2026-12-12T07:42:00-05:00", outcome: "granted", reason: null, gymName: null };
    for (const body of [
      null,
      "x",
      {},
      { supported: "yes", event: null },
      { supported: true, event: "att_1" },
      { supported: true, event: { ...ok, id: "" } },
      { supported: true, event: { ...ok, occurredAt: "nope" } },
      { supported: true, event: { ...ok, outcome: "voided" } },
      { supported: true, event: { ...ok, reason: 3 } },
    ]) {
      expect(parseAccessAnswer(body)).toBeNull();
    }
  });
});

describe("firstNameOf", () => {
  it("takes the first word, or null when blank", () => {
    expect(firstNameOf("Ana María Pérez")).toBe("Ana");
    expect(firstNameOf("  Bruno ")).toBe("Bruno");
    expect(firstNameOf("")).toBeNull();
    expect(firstNameOf(null)).toBeNull();
    expect(firstNameOf(undefined)).toBeNull();
  });
});
