"use client";

import { Repeat, TrendingUp } from "lucide-react";
import { useState } from "react";
import { BottomSheet } from "@/components/routine/BottomSheet";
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
          <p className="t-eyebrow">Tu ciclo de 4 semanas</p>
          <h2 id="cycle-title" className="t-headline mt-1 font-sans">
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
        <button type="button" onClick={() => setOpen(true)} className="btn-secondary btn-sm shrink-0">
          Ver plan
        </button>
      </div>

      <SegmentBar current={current} weeks={weeks} />

      <p className="t-body">
        <span className="font-medium text-ink">Esfuerzo objetivo:</span> {effortDetail(current)}.
      </p>
      {(current.phase === "deload" || adaptation) && <p className="t-meta">{current.explanation}</p>}
      <p className="t-meta">
        {adaptation ? "Tu ciclo 1 empieza el " : `Semana ${current.weekInCycle === 4 ? 1 : current.weekInCycle + 1} · ${current.nextPhaseLabel} empieza el `}
        {formatPhaseDate(current.nextPhaseDate)}.
      </p>

      {open && <PlanSheet current={current} weeks={weeks} onClose={() => setOpen(false)} />}
    </section>
  );
}

function SegmentBar({ current, weeks }: { current: MesocyclePhase; weeks: MesocycleWeek[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <ol className="grid grid-cols-4 gap-1.5" aria-label={`Semana ${current.weekInCycle} de 4`}>
        {weeks.map((w) => {
          const done = current.weekInCycle > w.weekInCycle;
          const now = current.weekInCycle === w.weekInCycle;
          const style = PHASE_STYLES[w.phase];
          return (
            <li
              key={w.weekInCycle}
              aria-current={now ? "step" : undefined}
              className={`h-1.5 rounded-full ${
                now ? `${style.bar} ${style.text} shadow-[0_0_10px_-2px_currentColor]` : done ? `${style.bar} opacity-40` : "bg-track"
              }`}
            />
          );
        })}
      </ol>
      <ol aria-hidden className="grid grid-cols-4 gap-1.5 text-xs">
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
  return (
    <BottomSheet title="Tu ciclo de 4 semanas" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="t-meta">
          Tres semanas subiendo el esfuerzo y una de descarga para recuperarte. El esfuerzo se mide de 1 a 10 (RPE): 7 significa que
          te quedan unas 3 repeticiones antes del fallo.
        </p>
        <ol className="list-group">
          {weeks.map((w) => {
            const now = current.weekInCycle === w.weekInCycle;
            return (
              <li key={w.weekInCycle} aria-current={now ? "step" : undefined} className={`px-4 py-3 ${now ? "bg-raised" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="t-headline text-[15px]">
                    Semana <span className="num">{w.weekInCycle}</span> · <span className={PHASE_STYLES[w.phase].text}>{w.label}</span>
                  </p>
                  <span className={`chip ${PHASE_STYLES[w.phase].chip}`}>
                    Esfuerzo <span className="num">{formatRange(w.rpeRange)}</span>
                  </span>
                </div>
                <p className="t-meta mt-1">{w.explanation}</p>
                {now && <p className="t-eyebrow mt-1.5 text-ink">Estás aquí</p>}
              </li>
            );
          })}
        </ol>
        <p className="t-body flex items-start gap-2">
          <Repeat className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
          Después de la semana 4 el ciclo se repite: vuelves a Inicio con pesos de partida más altos que en el ciclo anterior.
        </p>
        <p className="t-meta flex items-start gap-2">
          <TrendingUp className="mt-0.5 size-4 shrink-0" aria-hidden />
          Los pesos de cada ejercicio los sigue calculando el motor de progresión; el ciclo solo ajusta el esfuerzo y, en la descarga, las
          series y el peso.
        </p>
      </div>
    </BottomSheet>
  );
}
