"use client";

import { Check, DoorClosedLocked, MoonStar } from "lucide-react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { StartTrainingButton } from "@/components/training/TrainingEntry";
import {
  ACCESS_WATCH_LIMIT_MS,
  endsWatch,
  INITIAL_WATCH_STATE,
  isTerminalStatus,
  nextWatchStep,
  parseAccessAnswer,
  pollDelay,
  type WatchedAccessEvent,
  type WatchState,
  welcomeCopy,
} from "./accessWatch";

/** Today's planned session for the welcome (null on a rest day). */
export interface WelcomeToday {
  date: string;
  dayOfWeek: number;
  title: string;
}

export interface WelcomeInfo {
  firstName: string | null;
  today: WelcomeToday | null;
  /** Development only (fake TNT): `denegado` makes the demo event a denial. */
  demo?: string;
}

/**
 * Polls the member's latest door event while `enabled` (the QR is on screen) and the page
 * is visible, every 2.5 s and then slower (see pollDelay), for at most 10 minutes. A denial
 * is shown and the watch goes on (the member may fix it at reception and scan again);
 * it stops for good once a granted event is shown, when the feature is unsupported, or
 * on an auth answer (401/403). Any other failure is tried again.
 */
export function useAccessEventWatch(enabled: boolean, demo?: string): [WatchedAccessEvent | null, () => void] {
  const [event, setEvent] = useState<WatchedAccessEvent | null>(null);
  const finished = useRef(false);

  useEffect(() => {
    if (!enabled || finished.current) return;
    const url = `/api/access-events/latest${demo ? `?demo=${encodeURIComponent(demo)}` : ""}`;
    const startedAt = Date.now();
    let state: WatchState = INITIAL_WATCH_STATE;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    let stopped = false;

    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      timer = undefined;
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };

    const schedule = (delay: number) => {
      clearTimeout(timer);
      timer = undefined;
      if (stopped || document.visibilityState !== "visible") return;
      timer = setTimeout(() => void tick(), delay);
    };

    const tick = async () => {
      timer = undefined;
      if (stopped || controller || document.visibilityState !== "visible") return;
      if (Date.now() - startedAt >= ACCESS_WATCH_LIMIT_MS) return stop();
      const current = new AbortController();
      controller = current;
      let answer = null;
      let terminal = false;
      let retryAfter: string | null = null;
      try {
        const response = await fetch(url, { cache: "no-store", credentials: "same-origin", headers: { accept: "application/json" }, signal: current.signal });
        if (response.ok) answer = parseAccessAnswer(await response.json());
        else {
          terminal = isTerminalStatus(response.status);
          retryAfter = response.headers.get("retry-after");
        }
      } catch {
        // Offline, aborted or a body that is not JSON: try again on the next tick.
      }
      controller = null;
      if (stopped) return;
      if (terminal) return stop();
      if (answer) {
        const step = nextWatchStep(state, answer);
        if (step.kind === "stop") return stop();
        if (step.kind === "show") {
          setEvent(step.event);
          if (endsWatch(step.event)) {
            finished.current = true;
            return stop();
          }
        }
        state = step.state;
      }
      schedule(pollDelay(Date.now() - startedAt, retryAfter));
    };

    function onVisibility() {
      if (document.visibilityState === "visible") {
        if (!timer && !controller) schedule(0);
      } else {
        clearTimeout(timer);
        timer = undefined;
      }
    }

    document.addEventListener("visibilitychange", onVisibility);
    schedule(0);
    return stop;
  }, [enabled, demo]);

  const close = useCallback(() => setEvent(null), []);
  return [event, close];
}

/** A short buzz where the phone supports it (never on iOS Safari, which has no vibration API). */
function buzz(pattern: number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Not supported.
  }
}

/**
 * Full-screen result of the door scan: the welcome (granted) or the denial. Transform-only
 * entrance animations (off under reduced motion), announced as a status, focus on the heading.
 * On close, focus goes back to where it was, or to `returnFocus` (the QR screen's title).
 */
export function AccessResultOverlay({
  event,
  welcome,
  onClose,
  returnFocus,
}: {
  event: WatchedAccessEvent;
  welcome: WelcomeInfo;
  onClose: () => void;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const granted = event.outcome === "granted";
  const copy = welcomeCopy(welcome.firstName);

  useEffect(() => {
    const previous = document.activeElement;
    const fallback = returnFocus?.current;
    headingRef.current?.focus({ preventScroll: true });
    return () => {
      const target = previous instanceof HTMLElement && previous !== document.body && previous.isConnected ? previous : fallback;
      target?.focus({ preventScroll: true });
    };
  }, [returnFocus]);

  useEffect(() => {
    buzz(granted ? [40, 60, 90] : [180, 90, 180]);
  }, [granted]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className={`${granted ? "onb-shell" : "danger-shell"} fixed inset-0 z-[60] overflow-x-hidden overflow-y-auto overscroll-contain`}
      aria-labelledby="acceso-resultado"
      role="dialog"
      aria-modal="true"
    >
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {granted && (
          <div className="flex min-h-11 items-center justify-center">
            <BrandLogo variant="compact" width={96} />
          </div>
        )}
        <div role="status" aria-live={granted ? "polite" : "assertive"} className="anim-rise flex flex-1 flex-col items-center justify-center gap-5 py-10 text-center">
          <div className="relative">
            {granted && (
              <span
                aria-hidden="true"
                className="gate-glow anim-glow pointer-events-none absolute top-1/2 left-1/2 -z-10 size-72 -translate-x-1/2 -translate-y-1/2 rounded-full"
              />
            )}
            {granted ? (
              <span
                className="anim-pop flex size-24 items-center justify-center rounded-full text-on-brand shadow-glow ring-1 ring-highlight"
                style={{ backgroundImage: "var(--gradient-cta)" }}
              >
                <Check className="size-12" strokeWidth={3} aria-hidden="true" />
              </span>
            ) : (
              <span className="anim-pop flex size-20 items-center justify-center rounded-full bg-danger/12 text-danger ring-1 ring-danger/30">
                <DoorClosedLocked className="size-9" strokeWidth={1.75} aria-hidden="true" />
              </span>
            )}
          </div>

          <div className="flex flex-col items-center gap-2">
            {/* The denial never wears brand red: the eyebrow goes neutral there. */}
            {event.gymName && <p className={granted ? "t-eyebrow" : "text-eyebrow font-semibold text-muted uppercase"}>{event.gymName}</p>}
            <h2 id="acceso-resultado" ref={headingRef} tabIndex={-1} className="t-display text-balance outline-none">
              {granted ? copy.heading : "No se pudo abrir la puerta"}
            </h2>
            <p className={`t-headline max-w-[32ch] text-balance ${granted ? "text-ink-2" : "font-normal text-muted"}`}>
              {granted ? copy.line : (event.reason ?? "Acércate a recepción para ayudarte.")}
            </p>
          </div>

          {granted &&
            (welcome.today ? (
              <section className="card-hero mt-2 w-full text-left" aria-label="Tu entrenamiento de hoy">
                <p className="t-eyebrow">Tu entrenamiento de hoy</p>
                <p className="t-title mt-1 text-balance">{welcome.today.title}</p>
              </section>
            ) : (
              <p className="card-quiet t-body mt-2 flex w-full items-start gap-3 text-left text-ink-2">
                <MoonStar className="mt-0.5 size-5 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
                Hoy te toca descanso. Un poco de cardio suave o movilidad también suma.
              </p>
            ))}
        </div>

        <div className="anim-rise flex flex-col gap-3">
          {granted ? (
            <>
              {welcome.today && <StartTrainingButton date={welcome.today.date} dayOfWeek={welcome.today.dayOfWeek} />}
              <button type="button" onClick={onClose} className="btn-secondary btn-lg w-full">
                Cerrar
              </button>
            </>
          ) : (
            <button type="button" onClick={onClose} className="btn-danger btn-lg w-full">
              Entendido
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
