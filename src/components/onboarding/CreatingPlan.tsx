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
              className={`flex items-center gap-3 rounded-2xl border px-4 py-3.5 transition-colors ${
                state === "done"
                  ? "border-lime-400/40 bg-lime-400/10"
                  : state === "active"
                    ? "border-[#2c4675] bg-[#111c33]"
                    : state === "failed"
                      ? "border-rose-400/40 bg-rose-400/10"
                      : "border-[#1f3157] bg-[#111c33]/50"
              }`}
            >
              <span
                className={`flex size-7 shrink-0 items-center justify-center rounded-full ${
                  state === "done" ? "bg-lime-400 text-[#0a0f1a]" : state === "failed" ? "bg-rose-400 text-[#0a0f1a]" : "bg-[#1f3157] text-slate-300"
                }`}
                aria-hidden
              >
                {state === "done" && <Check className="size-4" strokeWidth={3} />}
                {state === "active" && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />}
                {state === "failed" && <AlertTriangle className="size-4" />}
              </span>
              <span className={`font-medium ${state === "pending" ? "text-slate-500" : "text-white"}`}>{label}</span>
              <span className="sr-only">
                {state === "done" ? "(hecho)" : state === "active" ? "(en curso)" : state === "failed" ? "(error)" : "(pendiente)"}
              </span>
            </li>
          );
        })}
      </ol>

      {error && (
        <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-rose-400/40 bg-rose-400/10 p-4">
          <p className="text-sm text-rose-100">
            <strong className="block text-rose-50">No se pudo crear tu plan.</strong>
            {error}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-white font-semibold text-[#0a0f1a] transition active:scale-[0.98]"
            >
              <RotateCcw className="size-4" aria-hidden /> Reintentar
            </button>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-11 items-center justify-center rounded-full border border-[#2c4675] px-4 font-medium text-slate-200"
            >
              Volver
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
