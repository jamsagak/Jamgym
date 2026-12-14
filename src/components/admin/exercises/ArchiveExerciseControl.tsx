"use client";

import { ArchiveRestore, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { archiveLibraryExerciseAction, restoreLibraryExerciseAction } from "@/app/admin/ejercicios/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";

/** "Eliminar" (archive, after a confirmation that says what stays) or "Restaurar" for an archived exercise. */
export function ArchiveExerciseControl({ exerciseId, name, archived, activeRoutines }: { exerciseId: string; name: string; archived: boolean; activeRoutines: number }) {
  const router = useRouter();
  const { show } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  function archive() {
    startTransition(async () => {
      const result = await archiveLibraryExerciseAction(exerciseId);
      if (!result.ok) return show({ variant: "error", title: "No se pudo eliminar", description: result.error });
      setConfirming(false);
      show({ variant: "info", title: "Ejercicio archivado", description: "Puedes restaurarlo desde los archivados." });
      router.refresh();
    });
  }

  function restore() {
    startTransition(async () => {
      const result = await restoreLibraryExerciseAction(exerciseId);
      if (!result.ok) return show({ variant: "error", title: "No se pudo restaurar", description: result.error });
      show({ variant: "info", title: "Ejercicio restaurado" });
      router.refresh();
    });
  }

  if (archived) {
    return (
      <div className="card flex flex-col gap-3">
        <p className="t-meta">Este ejercicio está archivado: no aparece en Ejercicios ni al armar rutinas. Las rutinas y el historial que ya lo tienen siguen funcionando.</p>
        <button type="button" className="btn-secondary w-full" disabled={pending} onClick={restore}>
          <ArchiveRestore className="size-4" aria-hidden="true" /> {pending ? "Restaurando…" : "Restaurar"}
        </button>
      </div>
    );
  }

  const routinesText =
    activeRoutines === 0
      ? "Ninguna rutina activa lo incluye ahora."
      : activeRoutines === 1
        ? "1 rutina activa lo incluye ahora: la seguirá mostrando."
        : `${activeRoutines} rutinas activas lo incluyen ahora: lo seguirán mostrando.`;

  return (
    <>
      <button type="button" className="btn-danger-quiet h-12 w-full" onClick={() => setConfirming(true)}>
        <Trash2 className="size-4" aria-hidden="true" /> Eliminar ejercicio
      </button>
      {confirming && (
        <BottomSheet
          title={`¿Eliminar “${name}”?`}
          subtitle="Deja de aparecer en Ejercicios y al armar rutinas."
          onClose={() => setConfirming(false)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-neutral flex-1" onClick={() => setConfirming(false)}>
                Volver
              </button>
              <button type="button" className="btn-danger flex-1" disabled={pending} onClick={archive}>
                {pending ? "Eliminando…" : "Eliminar"}
              </button>
            </div>
          }
        >
          <div className="t-body flex flex-col gap-2 pb-2">
            <p>{routinesText}</p>
            <p>El historial de los socios (series, cardio, récords) se conserva. Puedes restaurarlo cuando quieras desde los archivados.</p>
          </div>
        </BottomSheet>
      )}
    </>
  );
}
