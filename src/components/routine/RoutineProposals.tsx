"use client";

import { Check, ClipboardList, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { acceptRoutineProposalAction, rejectRoutineProposalAction } from "@/app/rutina/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";

export interface ProposalItem {
  id: string;
  name: string;
  trainerName: string | null;
  /** It adjusts the member's current routine rather than being a new one. */
  adjusted: boolean;
  days: { dayOfWeek: number; dayName: string; title: string; exercises: number }[];
}

/** Routines a trainer prepared: accept (becomes the active routine, new cycle) or reject. */
export function RoutineProposals({ proposals }: { proposals: ProposalItem[] }) {
  const router = useRouter();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  // Both answers are confirmed first: accepting replaces the active routine, rejecting is final.
  const [confirming, setConfirming] = useState<{ proposal: ProposalItem; accept: boolean } | null>(null);
  if (!proposals.length) return null;

  const answer = (p: ProposalItem, accept: boolean) =>
    startTransition(async () => {
      const result = accept ? await acceptRoutineProposalAction(p.id) : await rejectRoutineProposalAction(p.id);
      if (!result.ok) return show({ variant: "error", title: result.error });
      setConfirming(null);
      show({
        variant: "info",
        title: accept ? "Rutina activada" : "Rutina rechazada",
        description: accept ? `${p.name}. Empieza un ciclo nuevo esta semana.` : `Tu entrenador verá que no la usarás.`,
      });
      router.refresh();
    });

  return (
    <section id="propuestas" className="flex scroll-mt-4 flex-col gap-3">
      <h2 className="t-label font-sans">De tu entrenador</h2>
      {proposals.map((p) => (
        <article key={p.id} className="card-hero flex flex-col gap-4">
          <div>
            <p className="t-eyebrow flex items-center gap-1.5">
              <ClipboardList className="size-4" strokeWidth={1.75} aria-hidden="true" />{" "}
              {p.adjusted ? "Tu entrenador" : "Rutina de tu entrenador"}
              {p.trainerName ? ` ${p.trainerName}` : ""}
              {p.adjusted ? " ajustó tu rutina" : ""}
            </p>
            <p className="t-title mt-2 text-[22px]">{p.name}</p>
          </div>
          <ul className="flex flex-col divide-y divide-hairline rounded-control bg-tint px-3">
            {p.days.map((d) => (
              <li key={d.dayOfWeek} className="flex min-h-11 items-center justify-between gap-2 py-2 text-body">
                <span className="font-semibold text-ink">{d.dayName}</span>
                <span className="t-meta text-right">
                  {d.title} · {d.exercises} {d.exercises === 1 ? "ejercicio" : "ejercicios"}
                </span>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="btn-secondary"
              disabled={pending}
              onClick={() => setConfirming({ proposal: p, accept: false })}
            >
              <X className="size-4" aria-hidden="true" /> Rechazar
            </button>
            <button
              type="button"
              className="btn-primary h-11"
              disabled={pending}
              onClick={() => setConfirming({ proposal: p, accept: true })}
            >
              <Check className="size-4" /> Aceptar
            </button>
          </div>
        </article>
      ))}
      {confirming?.accept && (
        <BottomSheet
          title={`¿Usar «${confirming.proposal.name}»?`}
          subtitle={
            confirming.proposal.adjusted
              ? "Tu rutina pasa a ser la versión ajustada y empieza un ciclo nuevo esta semana. La anterior queda en Rutinas guardadas."
              : "Sustituye tu rutina activa y empieza un ciclo nuevo esta semana. La actual queda en Rutinas guardadas."
          }
          onClose={() => setConfirming(null)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={() => setConfirming(null)}>
                Cancelar
              </button>
              <button type="button" className="btn-primary flex-1" disabled={pending} onClick={() => answer(confirming.proposal, true)}>
                <Check className="size-4" /> Aceptar
              </button>
            </div>
          }
        >
          <span />
        </BottomSheet>
      )}
      {confirming && !confirming.accept && (
        <BottomSheet
          title={`¿Rechazar «${confirming.proposal.name}»?`}
          subtitle="Tu entrenador verá que no la usarás."
          onClose={() => setConfirming(null)}
        >
          <div className="flex flex-col gap-2 pt-1">
            <button type="button" className="btn-danger" disabled={pending} onClick={() => answer(confirming.proposal, false)}>
              <X className="size-4" /> Rechazar
            </button>
            <button type="button" className="btn-neutral h-12 w-full" onClick={() => setConfirming(null)}>
              Cancelar
            </button>
          </div>
        </BottomSheet>
      )}
    </section>
  );
}
