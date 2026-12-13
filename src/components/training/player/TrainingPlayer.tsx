"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { finishWorkoutSessionAction, getSessionSummaryAction } from "@/app/actions";
import { useToast } from "@/components/ui/Toast";
import { repUnit } from "@/domain/exerciseMetrics";
import { formatDecimal } from "@/lib/formatNumber";
import type { ExercisePickerData } from "@/server/routines/editor";
import type { SessionSummary, TrainingPlan } from "@/server/training/service";
import { beep, unlockAudio, useNow, useWakeLock, vibrate } from "./hooks";
import { CardioScreen, FinishScreen, PreviewScreen, RestScreen, StrengthScreen, WarmUpScreen } from "./screens";
import {
  appendSet,
  clearSession,
  closePartialExercises,
  createSession,
  deleteLoggedSet,
  editLoggedSet,
  fmtKg,
  formatClock,
  isFinished,
  loadSession,
  moveToOutbox,
  needsSync,
  nextPendingIndex,
  saveSession,
  sessionTotals,
  SOUND_KEY,
  type CardioEntry,
  type ExerciseProgress,
  type SetEntry,
  type TrainingSession,
} from "./session";
import { OFFLINE_MESSAGE, syncSession } from "./sync";
import { useTodayChanges } from "./TodayChanges";
import { GhostButton, PrimaryButton } from "./ui";

/**
 * Full-screen guided workout: preview → warm-up → exercises with the rest timer →
 * final summary. State lives in localStorage (per date) and every finished exercise
 * is saved on the server right away, into ONE workout for the whole session.
 */
export function TrainingPlayer({ plan: initialPlan, picker }: { plan: TrainingPlan; picker: ExercisePickerData }) {
  const router = useRouter();
  // Today-only replacements/skips from the preview; the session snapshots the resulting plan.
  const today = useTodayChanges(initialPlan, picker);
  const plan = today.plan;
  const { show, showAchievements } = useToast();
  const [loaded, setLoaded] = useState(false);
  const [session, setSession] = useState<TrainingSession | null>(null);
  const [other, setOther] = useState<TrainingSession | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [sound, setSound] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  /** The last save could not reach the server: retried on `online` and when the app is visible again. */
  const [offline, setOffline] = useState(false);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  /** Bumped to fetch the summary again (after reconnecting). */
  const [summaryAttempt, setSummaryAttempt] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const sessionRef = useRef<TrainingSession | null>(null);
  const syncingRef = useRef(false);
  const syncAgainRef = useRef(false);

  const update = useCallback((fn: (s: TrainingSession) => TrainingSession) => {
    const current = sessionRef.current;
    if (!current) return;
    const next = fn(current);
    sessionRef.current = next;
    saveSession(next);
    setSession(next);
  }, []);

  const runSync = useCallback(async () => {
    if (syncingRef.current) {
      syncAgainRef.current = true;
      return;
    }
    syncingRef.current = true;
    setSyncing(true);
    try {
      do {
        syncAgainRef.current = false;
        const result = await syncSession(() => sessionRef.current, update);
        if (result.unlocked.length) showAchievements(result.unlocked);
        setOffline(result.offline);
        // Offline is not an error: the sets stay on the phone and are sent when it reconnects.
        setSyncError(result.offline ? null : result.error);
        if (result.error) {
          if (!result.offline) show({ variant: "error", title: "No se pudo guardar el ejercicio", description: result.error });
          break;
        }
      } while (syncAgainRef.current);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [show, showAchievements, update]);

  // Restore a session saved for today (same routine day) or warn about another one.
  useEffect(() => {
    const stored = loadSession(plan.date);
    if (stored && stored.dayOfWeek === plan.dayOfWeek) {
      sessionRef.current = stored;
      setSession(stored);
      if (needsSync(stored)) void runSync();
    } else if (stored) {
      setOther(stored);
    }
    setSound(window.localStorage.getItem(SOUND_KEY) !== "off");
    setLoaded(true);
  }, [plan.date, plan.dayOfWeek, runSync]);

  // Back online (or back to the app): send what is waiting and reload a summary that failed.
  useEffect(() => {
    const retry = () => {
      if (document.visibilityState !== "visible") return;
      const current = sessionRef.current;
      if (current && needsSync(current)) void runSync();
      setSummaryError(null);
      setSummaryAttempt((n) => n + 1);
    };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [runSync]);

  const active = session !== null && session.phase !== "finish";
  useWakeLock(active);
  const now = useNow(active, 1000);

  // Final screen: once everything is saved, load the summary from the server.
  const workoutId = session?.workoutId ?? null;
  const atFinish = session?.phase === "finish";
  const pendingSaves = session && needsSync(session) ? 1 : 0;
  useEffect(() => {
    if (!atFinish || syncing || !workoutId || syncError || pendingSaves || summary) return;
    let cancelled = false;
    getSessionSummaryAction(workoutId)
      .then((result) => {
        if (cancelled) return;
        if (result.ok) setSummary(result.data);
        else setSummaryError(result.error);
      })
      // No connection: the summary stays local (never an endless spinner) until it reconnects.
      .catch(() => {
        if (!cancelled) setSummaryError(OFFLINE_MESSAGE);
      });
    return () => {
      cancelled = true;
    };
  }, [atFinish, syncing, workoutId, syncError, pendingSaves, summary, summaryAttempt]);

  if (!loaded) return <Shell />;

  // ---- actions --------------------------------------------------------------

  const start = () => {
    unlockAudio();
    const fresh = createSession(plan, Date.now());
    today.clearStored();
    sessionRef.current = fresh;
    saveSession(fresh);
    setSession(fresh);
    setOther(null);
  };

  const patchCurrent = (fn: (p: ExerciseProgress) => ExerciseProgress) =>
    update((s) => ({ ...s, progress: s.progress.map((p, i) => (i === s.index ? fn(p) : p)) }));

  /** After finishing the current exercise: rest (strength) and go to the next pending one, or finish. */
  const advance = (s: TrainingSession, restSec: number | null): TrainingSession => {
    const next = nextPendingIndex(s, s.index);
    if (next === null) return { ...s, phase: "finish", finishedAt: Date.now(), restEndsAt: null };
    if (restSec) return { ...s, index: next, phase: "rest", restEndsAt: Date.now() + restSec * 1000, restTotalSec: restSec };
    return { ...s, index: next, phase: "exercise", restEndsAt: null };
  };

  const setDone = () => {
    unlockAudio();
    update((s) => {
      const p = appendSet(s.progress[s.index]!, s.index, s.progress[s.index]!.draft);
      const item = s.items[s.index]!;
      const finished = p.sets.length >= p.targetSets;
      const progress = s.progress.map((x, i) => (i === s.index ? { ...p, status: finished ? ("done" as const) : p.status } : x));
      const updated = { ...s, progress };
      if (!finished) {
        return { ...updated, phase: "rest", restEndsAt: Date.now() + item.restSec * 1000, restTotalSec: item.restSec };
      }
      return advance(updated, item.restSec);
    });
    void runSync();
  };

  const cardioDone = (entry: CardioEntry) => {
    update((s) => advance({ ...s, progress: s.progress.map((p, i) => (i === s.index ? { ...p, cardio: entry, status: "done" } : p)) }, null));
    void runSync();
  };

  const skip = () => {
    update((s) => advance({ ...s, progress: s.progress.map((p, i) => (i === s.index ? { ...p, status: "skipped" } : p)) }, null));
    void runSync();
  };

  /** Corrects a logged set of the current exercise (saved ones are corrected on the server too). */
  const editSet = (setIndex: number, values: Pick<SetEntry, "weightKg" | "reps" | "rpe">) => {
    update((s) => editLoggedSet(s, s.index, setIndex, values));
    void runSync();
  };
  const deleteSet = (setIndex: number) => {
    update((s) => deleteLoggedSet(s, s.index, setIndex));
    void runSync();
  };

  const goNext = () => update((s) => advance(s, null));
  const back = () => update((s) => ({ ...s, index: Math.max(0, s.index - 1), phase: "exercise", restEndsAt: null }));
  const reopen = (extra: number) =>
    patchCurrent((p) => ({ ...p, status: "pending", targetSets: Math.max(p.targetSets, p.sets.length) + extra }));

  const endRest = (natural: boolean) => {
    const s = sessionRef.current;
    if (natural && s?.restEndsAt && Date.now() - s.restEndsAt < 5000) {
      vibrate([250, 120, 250]);
      if (sound) beep();
    }
    update((x) => ({ ...x, phase: "exercise", restEndsAt: null }));
  };

  const finishNow = () => {
    setExitOpen(false);
    update((s) => ({
      // Sets already done in the current exercise are kept (saved as a partial exercise).
      ...closePartialExercises(s),
      phase: "finish",
      finishedAt: Date.now(),
      restEndsAt: null,
    }));
    void runSync();
  };

  const leave = () => {
    router.push("/");
    router.refresh();
  };

  /** Ends the session now; whatever is still unsaved waits on the phone and is saved later. */
  const queueAndLeave = (s: TrainingSession, notes: string) => {
    // A save still in flight must not write the session back into today's slot.
    sessionRef.current = null;
    moveToOutbox(s, notes.trim());
    show(
      syncError
        ? { variant: "info", title: "Falta guardar parte del entrenamiento", description: "Lo intentaremos de nuevo; si sigue fallando, lo verás en Hoy." }
        : { variant: "info", title: "Sin conexión", description: OFFLINE_MESSAGE },
    );
    leave();
  };

  /** "Terminar" always has a way out: it never waits on the network and never drops a set. */
  const terminate = async (notes: string) => {
    const s = sessionRef.current;
    if (!s) return;
    if (needsSync(s)) {
      queueAndLeave(s, notes);
      return;
    }
    setFinishing(true);
    if (s.workoutId) {
      let result: Awaited<ReturnType<typeof finishWorkoutSessionAction>>;
      try {
        result = await finishWorkoutSessionAction({ workoutId: s.workoutId, notes: notes.trim() || undefined });
      } catch {
        queueAndLeave(s, notes);
        return;
      }
      if (!result.ok) {
        // Every exercise is already saved: only the note was not. Never trap the athlete here.
        show({ variant: "error", title: "Tu entrenamiento quedó guardado, pero no la nota", description: result.error });
      }
    }
    clearSession(s.date);
    leave();
  };

  const toggleSound = () =>
    setSound((on) => {
      window.localStorage.setItem(SOUND_KEY, on ? "off" : "on");
      return !on;
    });

  // ---- render ---------------------------------------------------------------

  if (!session) {
    return (
      <Shell onClose={() => router.push("/")}>
        <PreviewScreen
          plan={plan}
          today={today}
          other={other}
          onStart={start}
          onResumeOther={() => other && router.push(`/entrenar?dia=${other.dayOfWeek}`)}
        />
      </Shell>
    );
  }

  const total = session.items.length;
  const finishedCount = session.progress.filter(isFinished).length;
  const elapsed = formatClock(((session.finishedAt ?? now) - session.startedAt) / 1000);
  const item = session.items[session.index]!;
  const progress = session.progress[session.index]!;

  let body: React.ReactNode;
  if (session.phase === "warmup") {
    body = (
      <WarmUpScreen
        plan={plan}
        checked={session.warmupChecked}
        onToggle={(id) =>
          update((s) => ({
            ...s,
            warmupChecked: s.warmupChecked.includes(id) ? s.warmupChecked.filter((x) => x !== id) : [...s.warmupChecked, id],
          }))
        }
        onDone={() => update((s) => ({ ...s, phase: "exercise", index: nextPendingIndex(s, -1) ?? 0 }))}
      />
    );
  } else if (session.phase === "rest" && session.restEndsAt) {
    const nextSet = progress.sets.length + 1;
    body = (
      <RestScreen
        key={session.restEndsAt}
        endsAt={session.restEndsAt}
        totalSec={session.restTotalSec}
        nextLabel={progress.sets.length ? `${item.name}: serie ${nextSet} de ${progress.targetSets}` : item.name}
        nextDetail={
          item.cardio
            ? item.cardio.tracksSpeed
              ? `${formatDecimal(item.cardio.durationMin)} min · ${formatDecimal(item.cardio.speedKmh)} km/h`
              : `${formatDecimal(item.cardio.durationMin)} min`
            : `${progress.draft.weightKg > 0 ? `${fmtKg(progress.draft.weightKg)} × ` : ""}${progress.draft.reps} ${repUnit(item.strength?.timed ?? false)}`
        }
        sound={sound}
        onToggleSound={toggleSound}
        onAdd={() => update((s) => ({ ...s, restEndsAt: (s.restEndsAt ?? Date.now()) + 15_000, restTotalSec: s.restTotalSec + 15 }))}
        onSkip={() => endRest(false)}
      />
    );
  } else if (session.phase === "finish") {
    body = (
      <FinishScreen
        session={session}
        totals={sessionTotals(session)}
        summary={summary}
        loading={!syncError && !offline && (syncing || !!session.workoutId) && !summary && !summaryError}
        error={syncError}
        offline={offline || (!!summaryError && summaryError === OFFLINE_MESSAGE)}
        onRetry={() => void runSync()}
        onFinish={(notes) => void terminate(notes)}
        finishing={finishing}
      />
    );
  } else {
    const shared = {
      item,
      phase: plan.phase,
      progress,
      position: session.index + 1,
      total,
      canGoBack: session.index > 0,
      onSkip: skip,
      onBack: back,
      onNext: goNext,
      onRedo: () => reopen(0),
    };
    body = item.cardio ? (
      <CardioScreen key={session.index} {...shared} onDone={cardioDone} />
    ) : (
      <StrengthScreen
        key={session.index}
        {...shared}
        onDraft={(patch) => patchCurrent((p) => ({ ...p, draft: { ...p.draft, ...patch } }))}
        onSetDone={setDone}
        onAddSet={() => patchCurrent((p) => ({ ...p, targetSets: p.targetSets + 1 }))}
        onExtraSet={() => reopen(1)}
        onEditSet={editSet}
        onDeleteSet={deleteSet}
      />
    );
  }

  return (
    <Shell
      onClose={session.phase === "finish" ? undefined : () => setExitOpen(true)}
      progress={session.phase === "warmup" ? 0 : finishedCount / Math.max(1, total)}
      clock={elapsed}
    >
      {session.phase === "rest" && <RestTicker endsAt={session.restEndsAt} onEnd={() => endRest(true)} />}
      {body}
      {exitOpen && (
        <ExitSheet
          onResume={() => setExitOpen(false)}
          onPause={() => router.push("/")}
          onFinish={finishNow}
          hasProgress={finishedCount > 0 || progress.sets.length > 0}
        />
      )}
    </Shell>
  );
}

/** Ends the rest automatically at 0 (also after the screen was locked: the end is a timestamp). */
function RestTicker({ endsAt, onEnd }: { endsAt: number | null; onEnd: () => void }) {
  const now = useNow(endsAt !== null, 250);
  const fired = useRef(false);
  useEffect(() => {
    if (endsAt !== null && now >= endsAt && !fired.current) {
      fired.current = true;
      onEnd();
    }
  }, [endsAt, now, onEnd]);
  return null;
}

function Shell({
  children,
  onClose,
  progress,
  clock,
}: {
  children?: React.ReactNode;
  onClose?: () => void;
  progress?: number;
  clock?: string;
}) {
  return (
    <div className="onb-shell fixed inset-0 z-50 flex flex-col text-ink">
      <header className="mx-auto w-full max-w-xl px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex h-12 items-center gap-3">
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Salir del entrenamiento"
              className="btn-icon -ml-1 text-ink"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          ) : (
            <span className="-ml-1 size-11" aria-hidden />
          )}
          {progress !== undefined ? (
            <div
              role="progressbar"
              aria-label="Progreso del entrenamiento"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-track"
            >
              <div
                className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
                style={{ width: `${progress * 100}%`, backgroundImage: "var(--gradient-progress)" }}
              />
            </div>
          ) : (
            <span className="flex-1" />
          )}
          <span className="num t-meta min-w-11 text-right font-medium" aria-label={clock ? `Tiempo: ${clock}` : undefined}>
            {clock ?? ""}
          </span>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-xl px-5 pt-4 pb-40">{children}</div>
      </div>
    </div>
  );
}

function ExitSheet({
  onResume,
  onPause,
  onFinish,
  hasProgress,
}: {
  onResume: () => void;
  onPause: () => void;
  onFinish: () => void;
  hasProgress: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end bg-scrim backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exit-title"
      onClick={onResume}
    >
      <div
        className="anim-sheet mx-auto flex w-full max-w-xl flex-col gap-3 rounded-t-hero border-t border-hairline bg-overlay px-5 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-card"
        onClick={(e) => e.stopPropagation()}
      >
        <span aria-hidden="true" className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-line-strong" />
        <h2 id="exit-title" className="t-title text-[22px] leading-tight">
          ¿Salir del entrenamiento?
        </h2>
        <p className="t-meta">
          Lo que ya terminaste no se pierde, aunque estés sin conexión. Si sales, puedes continuar más tarde desde Hoy.
        </p>
        <PrimaryButton onClick={onResume}>Seguir entrenando</PrimaryButton>
        <GhostButton onClick={onPause} className="h-12 text-base">
          Pausar y salir
        </GhostButton>
        <GhostButton onClick={onFinish} className="h-12 text-base">
          {hasProgress ? "Terminar ahora" : "Terminar sin registrar"}
        </GhostButton>
      </div>
    </div>
  );
}
