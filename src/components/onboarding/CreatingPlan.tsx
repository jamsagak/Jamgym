"use client";

import { AlertTriangle, Check, Loader2, RotateCcw } from "lucide-react";

/**
 * Checklist shown while the onboarding server action runs. `done` is how many steps
 * are finished; the active step spins until the action resolves. No percentages.
 */
export function CreatingPlan({
  steps,
  done,
  error,
  onRetry,
  onBack,
}: {
  steps: string[];
  done: number;
  error: string | null;
  onRetry: () => void;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-col gap-6">
      <ol className="flex flex-col gap-3" aria-label="Progreso">
        {steps.map((label, i) => {
          const state = i < done ? "done" : i === done && !error ? "active" : i === done && error ? "failed" : "pending";
          return (
            <li
              key={label}
              className={`flex min-h-14 items-center gap-3 rounded-card border px-4 py-3.5 transition-colors ${
                state === "done"
                  ? "border-success/30 bg-success/8"
                  : state === "active"
                    ? "border-line-strong bg-surface shadow-card"
                    : state === "failed"
                      ? "border-danger/30 bg-danger/8"
                      : "border-hairline bg-surface/50"
              }`}
            >
              <span
                className={`flex size-7 shrink-0 items-center justify-center rounded-full ${state === "done" ? "anim-pop " : ""}${
                  state === "done" ? "bg-success text-canvas" : state === "failed" ? "bg-danger text-canvas" : "bg-raised text-ink-2"
                }`}
                aria-hidden
              >
                {state === "done" && <Check className="size-4" strokeWidth={3} />}
                {state === "active" && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />}
                {state === "failed" && <AlertTriangle className="size-4" />}
              </span>
              <span className={`t-headline text-[15px] ${state === "pending" ? "text-faint" : ""}`}>{label}</span>
              <span className="sr-only">
                {state === "done" ? "(hecho)" : state === "active" ? "(en curso)" : state === "failed" ? "(error)" : "(pendiente)"}
              </span>
            </li>
          );
        })}
      </ol>

      {error && (
        <div role="alert" className="flex flex-col gap-3 rounded-card border border-danger/30 bg-danger/8 p-4">
          <p className="t-meta text-danger">
            <strong className="block text-ink">No se pudo crear tu plan.</strong>
            {error}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={onRetry} className="btn-primary h-11 flex-1">
              <RotateCcw className="size-4" aria-hidden /> Reintentar
            </button>
            <button type="button" onClick={onBack} className="btn-secondary">
              Volver
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
