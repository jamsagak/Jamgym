import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrainingItem, TrainingPlan } from "@/server/training/service";

const actions = vi.hoisted(() => ({
  logSessionExerciseAction: vi.fn(),
  finishWorkoutSessionAction: vi.fn(),
  reviseSessionSetsAction: vi.fn(),
}));
vi.mock("@/app/actions", () => actions);

const {
  appendSet,
  createSession,
  deleteLoggedSet,
  describeUnsaved,
  editLoggedSet,
  loadSession,
  markSetsSaved,
  moveToOutbox,
  needsSync,
  outboxSessions,
  saveSession,
  storageKey,
  unsavedCount,
  unsyncedEntries,
} = await import("./session");
const { finishStoredSession, flushOutbox, OFFLINE_MESSAGE, syncSession } = await import("./sync");
type TrainingSession = import("./session").TrainingSession;
type ExerciseProgress = import("./session").ExerciseProgress;

/** In-memory localStorage and an `online` flag, enough for session.ts and sync.ts. */
function installBrowser() {
  const store = new Map<string, string>();
  const localStorage = {
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  const browser = { online: true };
  vi.stubGlobal("window", { localStorage, dispatchEvent: () => true });
  vi.stubGlobal("navigator", {
    get onLine() {
      return browser.online;
    },
  });
  return { store, browser };
}

const strengthItem = (exerciseId: string): TrainingItem =>
  ({ exerciseId, name: exerciseId, type: "strength", strength: { sets: 2, targetReps: 10, weightKg: 40 }, cardio: null }) as unknown as TrainingItem;
const cardioItem = (exerciseId: string): TrainingItem =>
  ({ exerciseId, name: exerciseId, type: "cardio", strength: null, cardio: { durationMin: 10 } }) as unknown as TrainingItem;

function sessionWithDoneSets(): TrainingSession {
  const plan = {
    date: "2026-12-12",
    dayOfWeek: 6,
    dayName: "Sábado",
    title: "Pierna",
    items: [strengthItem("squat"), cardioItem("bike")],
    streak: 0,
  } as unknown as TrainingPlan;
  const s = createSession(plan, Date.now());
  const set = { weightKg: 40, reps: 10, rpe: null };
  return {
    ...s,
    progress: [
      { ...s.progress[0]!, status: "done", sets: [set, set] },
      { ...s.progress[1]!, status: "done", cardio: { durationMin: 12, speedKmh: 0, inclinePct: 0, rpe: 6 } },
    ],
  };
}

const ok = <T>(data: T) => ({ ok: true as const, data });

describe("guided session sync (TR-03, TR-04)", () => {
  let browser: { online: boolean };
  beforeEach(() => {
    vi.resetAllMocks();
    ({ browser } = installBrowser());
  });

  it("keys every set and the cardio entry, stable across retries", () => {
    const session = sessionWithDoneSets();
    expect(unsyncedEntries(session).map((e) => e.keys)).toEqual([["0:0", "0:1"], ["1:cardio"]]);
    const partly = { ...session, progress: [{ ...session.progress[0]!, persisted: 1 }, session.progress[1]!] };
    expect(unsyncedEntries(partly)[0]!.keys).toEqual(["0:1"]);
    expect(describeUnsaved(unsavedCount(partly))).toBe("1 serie y 1 cardio");
    expect(describeUnsaved(unsavedCount({ ...session, progress: session.progress.map((p) => ({ ...p, persisted: 2, cardioPersisted: true })) }))).toBe("");
  });

  it("a network failure returns `offline` and keeps the sets; the retry sends the same keys", async () => {
    let session: TrainingSession | null = sessionWithDoneSets();
    const get = () => session;
    const update = (fn: (s: TrainingSession) => TrainingSession) => {
      session = session && fn(session);
    };

    actions.logSessionExerciseAction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const first = await syncSession(get, update);
    expect(first).toEqual({ unlocked: [], error: OFFLINE_MESSAGE, offline: true });
    expect(unsyncedEntries(session!)).toHaveLength(2);

    actions.logSessionExerciseAction.mockResolvedValue(ok({ workoutId: "w1", unlocked: [], xpGained: 8 }));
    const second = await syncSession(get, update);
    expect(second).toEqual({ unlocked: [], error: null, offline: false });
    expect(unsyncedEntries(session!)).toEqual([]);
    expect(session!.workoutId).toBe("w1");

    const calls = actions.logSessionExerciseAction.mock.calls.map(([input]) => input);
    // The lost first request and its retry are the same request: same session id, date and keys.
    expect(calls[0]).toMatchObject({ clientSessionId: session!.clientId, performedOn: "2026-12-12", entryKeys: ["0:0", "0:1"] });
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[2]).toMatchObject({ workoutId: "w1", entryKeys: ["1:cardio"], cardio: { exerciseId: "bike", durationMin: 12 } });
  });

  it("does not even try while the phone says it is offline", async () => {
    browser.online = false;
    const session = sessionWithDoneSets();
    const result = await syncSession(
      () => session,
      () => {},
    );
    expect(result.offline).toBe(true);
    expect(actions.logSessionExerciseAction).not.toHaveBeenCalled();
  });

  it("a rejected entry is an error, not offline (it is not retried automatically)", async () => {
    actions.logSessionExerciseAction.mockResolvedValue({ ok: false, error: "Revisa el peso" });
    const session = sessionWithDoneSets();
    const result = await syncSession(
      () => session,
      () => {},
    );
    expect(result).toEqual({ unlocked: [], error: "Revisa el peso", offline: false });
  });

  it("finishStoredSession saves what is left on the session's date, then closes it; offline keeps it", async () => {
    actions.logSessionExerciseAction.mockResolvedValue(ok({ workoutId: "w1", unlocked: [{ code: "x", title: "X", description: "", xp: 5 }], xpGained: 8 }));
    actions.finishWorkoutSessionAction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const stored: TrainingSession[] = [];
    const session = sessionWithDoneSets();

    const offline = await finishStoredSession(session, "Bien", (s) => stored.push(s));
    expect(offline.status).toBe("offline");
    // Every step was persisted, so the retry sends nothing twice.
    expect(unsyncedEntries(stored.at(-1)!)).toEqual([]);

    actions.finishWorkoutSessionAction.mockResolvedValue(ok({}));
    const saved = await finishStoredSession(stored.at(-1)!, "Bien", (s) => stored.push(s));
    expect(saved).toEqual({ status: "saved", unlocked: [], workoutId: "w1" });
    expect(actions.finishWorkoutSessionAction).toHaveBeenLastCalledWith({ workoutId: "w1", notes: "Bien" });
    expect(actions.logSessionExerciseAction).toHaveBeenCalledTimes(2);
  });

  it("finishStoredSession saves the sets of an exercise left halfway instead of dropping them (TR-05)", async () => {
    actions.logSessionExerciseAction.mockResolvedValue(ok({ workoutId: "w1", unlocked: [], xpGained: 8 }));
    actions.finishWorkoutSessionAction.mockResolvedValue(ok({}));
    const plan = { date: "2026-12-11", dayOfWeek: 5, dayName: "", title: "", items: [strengthItem("squat")], streak: 0 } as unknown as TrainingPlan;
    const s = createSession(plan, 0);
    const set = { weightKg: 60, reps: 8, rpe: null };
    const session: TrainingSession = { ...s, progress: [{ ...s.progress[0]!, status: "pending", sets: [set, set], targetSets: 3 }] };
    const stored: TrainingSession[] = [];

    const result = await finishStoredSession(session, "", (x) => stored.push(x));

    expect(result).toEqual({ status: "saved", unlocked: [], workoutId: "w1" });
    expect(actions.logSessionExerciseAction).toHaveBeenCalledWith(
      expect.objectContaining({ performedOn: "2026-12-11", strength: { exerciseId: "squat", sets: [set, set] } }),
    );
    expect(unsavedCount(stored.at(-1)!)).toEqual({ sets: 0, cardio: 0, changes: 0 });
  });

  it("a session with nothing saved and nothing pending closes without a request", async () => {
    const plan = { date: "2026-12-12", dayOfWeek: 6, dayName: "", title: "", items: [strengthItem("squat")], streak: 0 } as unknown as TrainingPlan;
    const result = await finishStoredSession(createSession(plan, 0), "", () => {});
    expect(result).toEqual({ status: "saved", unlocked: [], workoutId: null });
    expect(actions.logSessionExerciseAction).not.toHaveBeenCalled();
    expect(actions.finishWorkoutSessionAction).not.toHaveBeenCalled();
  });
});

describe("outbox: sessions ended offline (TR-03)", () => {
  let store: Map<string, string>;
  let browser: { online: boolean };
  beforeEach(() => {
    vi.resetAllMocks();
    ({ store, browser } = installBrowser());
  });

  it("'Terminar' offline moves the session out of today's slot; it is saved when the connection is back", async () => {
    const session = sessionWithDoneSets();
    saveSession(session);
    moveToOutbox(session, "Me costó");
    expect(store.has(storageKey(session.date))).toBe(false);
    expect(outboxSessions()).toEqual([expect.objectContaining({ clientId: session.clientId, closingNotes: "Me costó" })]);

    browser.online = false;
    expect(await flushOutbox()).toEqual([]);
    expect(outboxSessions()).toHaveLength(1);

    browser.online = true;
    actions.logSessionExerciseAction.mockResolvedValue(ok({ workoutId: "w9", unlocked: [], xpGained: 3 }));
    actions.finishWorkoutSessionAction.mockResolvedValue(ok({}));
    const done = await flushOutbox();
    expect(done.map((d) => d.result.status)).toEqual(["saved"]);
    expect(actions.finishWorkoutSessionAction).toHaveBeenCalledWith({ workoutId: "w9", notes: "Me costó" });
    expect(outboxSessions()).toEqual([]);
  });

  it("a rejected save stays in the outbox with its error and waits for the athlete", async () => {
    const session = sessionWithDoneSets();
    moveToOutbox(session, "");
    actions.logSessionExerciseAction.mockResolvedValue({ ok: false, error: "Solo puedes registrar entrenamientos de los últimos 7 días." });
    const done = await flushOutbox();
    expect(done[0]?.result).toMatchObject({ status: "error" });
    expect(outboxSessions()[0]?.saveError).toMatch(/7 días/);

    // Not retried automatically (it would fail the same way every time).
    actions.logSessionExerciseAction.mockClear();
    expect(await flushOutbox()).toEqual([]);
    expect(actions.logSessionExerciseAction).not.toHaveBeenCalled();
  });

  it("sessions stored before client ids existed get one, persisted so retries reuse it", () => {
    const { clientId: _drop, ...legacy } = sessionWithDoneSets();
    void _drop;
    store.set(storageKey(legacy.date), JSON.stringify(legacy));
    const loaded = loadSession(legacy.date)!;
    expect(loaded.clientId).toMatch(/^[0-9a-f-]{36}$/);
    expect(loadSession(legacy.date)!.clientId).toBe(loaded.clientId);
  });
});

describe("correcting logged sets in the player (TR-13)", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    vi.resetAllMocks();
    ({ store } = installBrowser());
  });

  const tracked = (initial: TrainingSession) => {
    let session: TrainingSession | null = initial;
    return {
      get: () => session,
      update: (fn: (s: TrainingSession) => TrainingSession) => {
        session = session && fn(session);
      },
      current: () => session!,
    };
  };

  it("new sets get stable keys that are never reused, even after a delete", () => {
    const base = sessionWithDoneSets();
    let p: ExerciseProgress = { ...base.progress[0]!, sets: [], status: "pending" };
    p = appendSet(p, 0, { weightKg: 40, reps: 10, rpe: null });
    p = appendSet(p, 0, { weightKg: 40, reps: 9, rpe: null });
    expect(p.sets.map((x) => x.key)).toEqual(["0:0", "0:1"]);
    const afterDelete = deleteLoggedSet({ ...base, progress: [p, base.progress[1]!] }, 0, 0);
    const again = appendSet(afterDelete.progress[0]!, 0, { weightKg: 42.5, reps: 8, rpe: null });
    expect(again.sets.map((x) => x.key)).toEqual(["0:1", "0:2"]);
  });

  it("sets stored before keys existed are keyed by position when loaded (the keys they were saved with)", () => {
    const legacy = sessionWithDoneSets();
    store.set(storageKey(legacy.date), JSON.stringify({ ...legacy, progress: [{ ...legacy.progress[0]!, persisted: 2 }, legacy.progress[1]!] }));
    const loaded = loadSession(legacy.date)!;
    expect(loaded.progress[0]!.sets.map((x) => x.key)).toEqual(["0:0", "0:1"]);
    // Deleting the first one addresses the saved set "0:0", not the one that moves into its place.
    const deleted = deleteLoggedSet(loaded, 0, 0);
    expect(deleted.setOps).toEqual([{ kind: "delete", key: "0:0" }]);
    expect(deleted.progress[0]).toMatchObject({ persisted: 1, sets: [{ key: "0:1" }] });
  });

  it("an unsaved set is corrected on the phone only; a saved one queues an edit by key", () => {
    const session = sessionWithDoneSets();
    const local = editLoggedSet(session, 0, 1, { weightKg: 45, reps: 10, rpe: 8 });
    expect(local.setOps).toBeUndefined();
    expect(unsyncedEntries(local)[0]).toMatchObject({ keys: ["0:0", "0:1"], sets: [{ weightKg: 40 }, { weightKg: 45, rpe: 8 }] });

    const saved = { ...session, workoutId: "w1", progress: [{ ...session.progress[0]!, persisted: 2 }, { ...session.progress[1]!, cardioPersisted: true }] };
    const once = editLoggedSet(saved, 0, 1, { weightKg: 45, reps: 10, rpe: null });
    const twice = editLoggedSet(once, 0, 1, { weightKg: 42.5, reps: 10, rpe: null });
    // One op per key: the latest correction wins.
    expect(twice.setOps).toEqual([{ kind: "edit", key: "0:1", weightKg: 42.5, reps: 10, rpe: null }]);
    expect(needsSync(twice)).toBe(true);
    expect(describeUnsaved(unsavedCount(twice))).toBe("1 corrección");
    // Deleting it replaces the pending edit with a delete.
    expect(deleteLoggedSet(twice, 0, 1).setOps).toEqual([{ kind: "delete", key: "0:1" }]);
  });

  it("an exercise left without sets is pending again", () => {
    const session = sessionWithDoneSets();
    const one = deleteLoggedSet(session, 0, 0);
    expect(one.progress[0]!.status).toBe("done");
    expect(deleteLoggedSet(one, 0, 0).progress[0]).toMatchObject({ status: "pending", sets: [] });
  });

  it("sync sends the corrections after the new sets, then drops them; an emptied workout is forgotten", async () => {
    const session = sessionWithDoneSets();
    const saved = { ...session, workoutId: "w1", progress: [{ ...session.progress[0]!, persisted: 2 }, { ...session.progress[1]!, cardioPersisted: true }] };
    const t = tracked(deleteLoggedSet(editLoggedSet(saved, 0, 0, { weightKg: 45, reps: 10, rpe: null }), 0, 1));
    actions.reviseSessionSetsAction.mockResolvedValue(ok({ workoutId: "w1", unlocked: [{ code: "pr", title: "R", description: "", xp: 25 }], revoked: 0 }));

    const result = await syncSession(t.get, t.update);
    expect(result).toEqual({ unlocked: [expect.objectContaining({ code: "pr" })], error: null, offline: false });
    expect(actions.reviseSessionSetsAction).toHaveBeenCalledWith({
      workoutId: "w1",
      edits: [{ key: "0:0", weightKg: 45, reps: 10, rpe: null }],
      deletes: ["0:1"],
    });
    expect(t.current().setOps).toEqual([]);
    expect(needsSync(t.current())).toBe(false);

    // The server removed a workout left empty: the session forgets it.
    actions.reviseSessionSetsAction.mockResolvedValue(ok({ workoutId: null, unlocked: [], revoked: 3 }));
    const emptied = tracked(deleteLoggedSet(t.current(), 0, 0));
    await syncSession(emptied.get, emptied.update);
    expect(emptied.current().workoutId).toBeNull();
  });

  it("a correction that cannot reach the server stays queued for the retry", async () => {
    const session = sessionWithDoneSets();
    const saved = { ...session, workoutId: "w1", progress: [{ ...session.progress[0]!, persisted: 2 }, { ...session.progress[1]!, cardioPersisted: true }] };
    const t = tracked(deleteLoggedSet(saved, 0, 1));
    actions.reviseSessionSetsAction.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect((await syncSession(t.get, t.update)).offline).toBe(true);
    expect(t.current().setOps).toEqual([{ kind: "delete", key: "0:1" }]);
  });

  it("a set changed while its save was in flight is corrected right after (no lost edit)", () => {
    const session = sessionWithDoneSets();
    const keyed = { ...session, progress: [appendSet(appendSet({ ...session.progress[0]!, sets: [] }, 0, { weightKg: 40, reps: 10, rpe: null }), 0, { weightKg: 40, reps: 10, rpe: null }), session.progress[1]!] };
    const [entry] = unsyncedEntries(keyed);
    // While the request is out, the athlete fixes set 1 and deletes set 2.
    const changed = deleteLoggedSet(editLoggedSet(keyed, 0, 0, { weightKg: 42.5, reps: 10, rpe: null }), 0, 1);
    const after = markSetsSaved(changed, 0, { keys: entry!.keys, sets: entry!.sets });
    expect(after.progress[0]!.persisted).toBe(1);
    expect(after.setOps).toEqual([
      { kind: "edit", key: "0:0", weightKg: 42.5, reps: 10, rpe: null },
      { kind: "delete", key: "0:1" },
    ]);
  });
});
