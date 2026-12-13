import { describe, expect, it } from "vitest";
import {
  ACCESS_FAST_POLL_MS,
  ACCESS_POLL_INTERVAL_MS,
  ACCESS_SLOW_POLL_INTERVAL_MS,
  ACCESS_WATCH_LIMIT_MS,
  endsWatch,
  firstNameOf,
  INITIAL_WATCH_STATE,
  isTerminalStatus,
  nextWatchStep,
  parseAccessAnswer,
  pollDelay,
  type AccessAnswer,
  type WatchedAccessEvent,
  type WatchState,
  welcomeCopy,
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
  it("polls every 3 s for the first minute, then every 10 s, for at most 3 minutes (about 32 polls, TNT-03)", () => {
    expect(ACCESS_POLL_INTERVAL_MS).toBe(3_000);
    expect(ACCESS_FAST_POLL_MS).toBe(60_000);
    expect(ACCESS_SLOW_POLL_INTERVAL_MS).toBe(10_000);
    expect(ACCESS_WATCH_LIMIT_MS).toBe(180_000);
    expect(pollDelay(0)).toBe(3_000);
    expect(pollDelay(ACCESS_FAST_POLL_MS - 1)).toBe(3_000);
    expect(pollDelay(ACCESS_FAST_POLL_MS)).toBe(10_000);
    // Polls of one open QR with every answer immediate: the most it can ever cost TNT.
    let polls = 0;
    for (let t = 0; t < ACCESS_WATCH_LIMIT_MS; t += pollDelay(t)) polls += 1;
    expect(polls).toBeLessThanOrEqual(32);
  });

  it("honours Retry-After seconds (never sooner than the interval, at most 30 s); ignores dates and junk", () => {
    expect(pollDelay(0, "5")).toBe(5_000);
    expect(pollDelay(0, "1")).toBe(3_000);
    expect(pollDelay(ACCESS_FAST_POLL_MS, "15")).toBe(15_000);
    expect(pollDelay(ACCESS_FAST_POLL_MS, "3")).toBe(10_000);
    expect(pollDelay(0, "3600")).toBe(30_000);
    expect(pollDelay(0, "Wed, 21 Oct 2026 07:28:00 GMT")).toBe(3_000);
    expect(pollDelay(0, "-5")).toBe(3_000);
    expect(pollDelay(0, null)).toBe(3_000);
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
    const baselineOf = (e: WatchedAccessEvent) => ({ baselineSet: true, baseline: { id: e.id, occurredAt: e.occurredAt } });
    expect(run([answer(old), answer(old), answer(fresh)])).toEqual({ kind: "show", event: fresh, state: baselineOf(fresh) });
    const denied = event("den_9", "2026-12-12T12:42:30Z", { outcome: "denied", reason: "Tu membresía está congelada." });
    expect(run([answer(old), answer(denied)])).toEqual({ kind: "show", event: denied, state: baselineOf(denied) });
    // No event at first, then one: it is new.
    expect(run([answer(null), answer(fresh)])).toEqual({ kind: "show", event: fresh, state: baselineOf(fresh) });
  });

  it("an older event with another id (the baseline was voided) is not a new arrival; offsets are compared as instants", () => {
    const base = event("att_5", "2026-12-12T12:40:00Z");
    expect(run([answer(base), answer(event("att_4", "2026-12-12T07:10:00-05:00"))]).kind).toBe("continue");
    // Same instant written with another offset: not older, so a different id shows.
    expect(run([answer(base), answer(event("den_6", "2026-12-12T07:40:00-05:00", { outcome: "denied" }))]).kind).toBe("show");
  });

  it("a denial keeps the watch going: the same denial again shows nothing, a later check-in shows the welcome", () => {
    const old = event("att_1", "2026-12-12T07:00:00-05:00");
    const denied = event("den_2", "2026-12-12T07:41:00-05:00", { outcome: "denied", reason: "Tienes un pago pendiente. Acércate a recepción." });
    const granted = event("att_3", "2026-12-12T07:44:00-05:00");
    const base = run([answer(old)]);
    if (base.kind !== "continue") throw new Error("expected a baseline");
    const shown = nextWatchStep(base.state, answer(denied));
    expect(shown.kind).toBe("show");
    if (shown.kind !== "show") return;
    expect(endsWatch(shown.event)).toBe(false);
    expect(nextWatchStep(shown.state, answer(denied))).toEqual({ kind: "continue", state: shown.state });
    const welcome = nextWatchStep(shown.state, answer(granted));
    expect(welcome).toMatchObject({ kind: "show", event: granted });
    if (welcome.kind === "show") expect(endsWatch(welcome.event)).toBe(true);
  });

  it("unsupported stops at once, even before a baseline", () => {
    expect(run([answer(null, false)])).toEqual({ kind: "stop" });
    expect(run([answer(event("att_1", "2026-12-12T07:00:00-05:00")), answer(null, false)])).toEqual({ kind: "stop" });
  });

  it("stops only on 401/403 and keeps polling through anything else (a 500 is a passing hiccup)", () => {
    for (const status of [401, 403]) expect(isTerminalStatus(status)).toBe(true);
    for (const status of [400, 404, 429, 500, 502, 503, 504]) expect(isTerminalStatus(status)).toBe(false);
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

describe("welcomeCopy", () => {
  it("greets by first name in neutral words (never assumes Bienvenido / Bienvenida)", () => {
    expect(welcomeCopy("Ana")).toEqual({ heading: "¡Hola, Ana!", line: "Te damos la bienvenida. Es hora de entrenar." });
    expect(welcomeCopy(null).heading).toBe("¡Hola!");
    expect(JSON.stringify([welcomeCopy("Ana"), welcomeCopy(null)])).not.toMatch(/Bienvenid[oa]/);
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
