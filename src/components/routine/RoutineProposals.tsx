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
    <section id="propuestas" className="flex scroll-mt-4 flex-col gap-2">
      <h2 className="section-title mb-0">
        <ClipboardList className="size-4 text-accent" /> De tu entrenador
      </h2>
      {proposals.map((p) => (
        <article key={p.id} className="card flex flex-col gap-3 border-brand-strong/40">
          <div>
            <p className="chip bg-brand/15 text-accent-soft">Rutina de tu entrenador{p.trainerName ? ` ${p.trainerName}` : ""}</p>
            <p className="mt-2 text-lg font-semibold">{p.name}</p>
          </div>
          <ul className="flex flex-col gap-1 text-sm">
            {p.days.map((d) => (
              <li key={d.dayOfWeek} className="flex justify-between gap-2">
                <span className="font-medium">{d.dayName}</span>
                <span className="text-right text-muted">
                  {d.title} · {d.exercises} {d.exercises === 1 ? "ejercicio" : "ejercicios"}
                </span>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary" disabled={pending} onClick={() => setConfirming({ proposal: p, accept: false })}>
              <X className="size-4" /> Rechazar
            </button>
            <button type="button" className="btn-primary" disabled={pending} onClick={() => setConfirming({ proposal: p, accept: true })}>
              <Check className="size-4" /> Aceptar
            </button>
          </div>
        </article>
      ))}
      {confirming?.accept && (
        <BottomSheet
          title={`¿Usar «${confirming.proposal.name}»?`}
          subtitle="Sustituye tu rutina activa y empieza un ciclo nuevo esta semana. La actual queda en Rutinas guardadas."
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
        <BottomSheet title={`¿Rechazar «${confirming.proposal.name}»?`} subtitle="Tu entrenador verá que no la usarás." onClose={() => setConfirming(null)}>
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              className="btn-primary h-12 bg-danger text-canvas hover:bg-danger/85"
              disabled={pending}
              onClick={() => answer(confirming.proposal, false)}
            >
              <X className="size-4" /> Rechazar
            </button>
            <button type="button" className="btn-secondary h-12" onClick={() => setConfirming(null)}>
              Cancelar
            </button>
          </div>
        </BottomSheet>
      )}
    </section>
  );
}
