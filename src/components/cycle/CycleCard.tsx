"use client";

import { Repeat, TrendingUp, X } from "lucide-react";
import { useEffect, useState } from "react";
import { effortDetail, formatRange, type MesocyclePhase, type MesocycleWeek } from "@/domain/periodization";
import type { CycleStatus } from "@/server/routines/service";
import { formatPhaseDate, PHASE_STYLES } from "./phaseStyles";

/** Mesocycle header for "Mi rutina": phase, 4-segment progress, effort target and the plan sheet. */
export function CycleCard({ cycle }: { cycle: CycleStatus }) {
  const [open, setOpen] = useState(false);
  const { current, weeks } = cycle;
  const adaptation = current.phase === "adaptation";

  return (
    <section className="card flex flex-col gap-3" aria-labelledby="cycle-title">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">Tu ciclo de 4 semanas</p>
          <h2 id="cycle-title" className="mt-0.5 font-semibold text-ink">
            {adaptation ? (
              current.title
            ) : (
              <>
                Ciclo {current.cycle} · Semana {current.weekInCycle} —{" "}
                <span className={PHASE_STYLES[current.phase].text}>{current.label}</span>
              </>
            )}
          </h2>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="btn-secondary shrink-0 px-3 py-1.5 text-sm">
          Ver plan
        </button>
      </div>

      <SegmentBar current={current} weeks={weeks} />

      <p className="text-sm text-ink-2">
        <span className="font-medium text-ink">Esfuerzo objetivo:</span> {effortDetail(current)}.
      </p>
      {(current.phase === "deload" || adaptation) && <p className="text-sm text-muted">{current.explanation}</p>}
      <p className="text-xs text-faint">
        {adaptation ? "Tu ciclo 1 empieza el " : `Semana ${current.weekInCycle === 4 ? 1 : current.weekInCycle + 1} · ${current.nextPhaseLabel} empieza el `}
        {formatPhaseDate(current.nextPhaseDate)}.
      </p>

      {open && <PlanSheet current={current} weeks={weeks} onClose={() => setOpen(false)} />}
    </section>
  );
}

function SegmentBar({ current, weeks }: { current: MesocyclePhase; weeks: MesocycleWeek[] }) {
  return (
    <div className="flex flex-col gap-1">
      <ol className="grid grid-cols-4 gap-1.5" aria-label={`Semana ${current.weekInCycle} de 4`}>
        {weeks.map((w) => {
          const done = current.weekInCycle > w.weekInCycle;
          const now = current.weekInCycle === w.weekInCycle;
          return (
            <li
              key={w.weekInCycle}
              aria-current={now ? "step" : undefined}
              className={`h-2 rounded-full ${now ? PHASE_STYLES[w.phase].bar : done ? `${PHASE_STYLES[w.phase].bar} opacity-40` : "bg-raised"}`}
            />
          );
        })}
      </ol>
      <ol aria-hidden className="grid grid-cols-4 gap-1.5 text-[11px]">
        {weeks.map((w) => (
          <li key={w.weekInCycle} className={current.weekInCycle === w.weekInCycle ? "font-semibold text-ink" : "text-faint"}>
            {w.label}
          </li>
        ))}
      </ol>
    </div>
  );
}

function PlanSheet({ current, weeks, onClose }: { current: MesocyclePhase; weeks: MesocycleWeek[]; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end bg-black/60" role="dialog" aria-modal="true" aria-labelledby="plan-title" onClick={onClose}>
      <div
        className="mx-auto flex max-h-[90dvh] w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-t-3xl border-t border-line bg-canvas px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="plan-title" className="text-lg font-bold">
            Tu ciclo de 4 semanas
          </h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="p-1 text-muted hover:text-ink">
            <X className="size-5" />
          </button>
        </div>
        <p className="text-sm text-muted">
          Tres semanas subiendo el esfuerzo y una de descarga para recuperarte. El esfuerzo se mide de 1 a 10 (RPE): 7 significa que
          te quedan unas 3 repeticiones antes del fallo.
        </p>
        <ol className="flex flex-col gap-2">
          {weeks.map((w) => {
            const now = current.weekInCycle === w.weekInCycle;
            return (
              <li
                key={w.weekInCycle}
                aria-current={now ? "step" : undefined}
                className={`rounded-2xl border p-3 ${now ? "border-brand-strong/60 bg-brand/5" : "border-line bg-surface/70"}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">
                    Semana {w.weekInCycle} · <span className={PHASE_STYLES[w.phase].text}>{w.label}</span>
                  </p>
                  <span className={`chip ${PHASE_STYLES[w.phase].chip}`}>Esfuerzo {formatRange(w.rpeRange)}</span>
                </div>
                <p className="mt-1 text-sm text-muted">{w.explanation}</p>
                {now && <p className="mt-1 text-xs font-semibold text-accent">Estás aquí</p>}
              </li>
            );
          })}
        </ol>
        <p className="flex items-start gap-2 text-sm text-ink-2">
          <Repeat className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
          Después de la semana 4 el ciclo se repite: vuelves a Inicio con pesos de partida más altos que en el ciclo anterior.
        </p>
        <p className="flex items-start gap-2 text-xs text-faint">
          <TrendingUp className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Los pesos de cada ejercicio los sigue calculando el motor de progresión; el ciclo solo ajusta el esfuerzo y, en la descarga, las
          series y el peso.
        </p>
      </div>
    </div>
  );
}
