"use client";

import { Archive, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { activateSavedRoutineAction } from "@/app/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";
import { formatShortDate } from "@/domain/dates";
import type { SavedRoutine } from "@/server/routines/service";

/** "Rutinas guardadas": inactive routines (e.g. copies of a friend's routine) with "Usar" (after a confirmation). */
export function SavedRoutines({ routines }: { routines: SavedRoutine[] }) {
  const { show } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState<SavedRoutine | null>(null);
  if (!routines.length) return null;

  const activate = (r: SavedRoutine) =>
    startTransition(async () => {
      const result = await activateSavedRoutineAction(r.id);
      if (result.ok) {
        setConfirming(null);
        show({ title: "Rutina activada", description: `${r.name}. Empieza un ciclo nuevo esta semana.`, variant: "info" });
        router.refresh();
      } else show({ title: result.error, variant: "error" });
    });

  return (
    <section>
      <h2 className="section-title">
        <Archive className="size-4 text-muted" /> Rutinas guardadas
      </h2>
      <ul className="card flex flex-col divide-y divide-line p-0">
        {routines.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{r.name}</p>
              <p className="text-xs text-faint">
                {r.days} {r.days === 1 ? "día" : "días"} · {formatShortDate(r.createdOn)}
                {r.copiedFrom && <> · copiada de @{r.copiedFrom}</>}
                {r.fromTrainer && <> · de tu entrenador{r.trainerName ? ` ${r.trainerName}` : ""}</>}
              </p>
            </div>
            <button
              type="button"
              disabled={pending}
              aria-label={`Usar ${r.name}`}
              className="btn-secondary px-3 py-2 text-sm"
              onClick={() => setConfirming(r)}
            >
              <Play className="size-4" /> Usar
            </button>
          </li>
        ))}
      </ul>

      {confirming && (
        <BottomSheet
          title={`¿Usar «${confirming.name}» como tu rutina?`}
          subtitle="Sustituye tu rutina activa y empieza un ciclo nuevo esta semana. La actual queda en Rutinas guardadas."
          onClose={() => setConfirming(null)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={() => setConfirming(null)}>
                Cancelar
              </button>
              <button type="button" className="btn-primary flex-1" disabled={pending} onClick={() => activate(confirming)}>
                <Play className="size-4" /> Usar
              </button>
            </div>
          }
        >
          <span />
        </BottomSheet>
      )}
    </section>
  );
}
