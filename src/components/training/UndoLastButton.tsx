"use client";

import { Undo2 } from "lucide-react";
import { useTransition } from "react";
import { deleteLastWorkoutAction } from "@/app/actions";
import { useToast } from "@/components/ui/Toast";

/** Deletes the most recently logged workout (any exercise), after confirmation. */
export function UndoLastButton() {
  const { show } = useToast();
  const [pending, startTransition] = useTransition();

  function undo() {
    if (!window.confirm("¿Borrar el último entrenamiento registrado? Esta acción no se puede deshacer.")) return;
    startTransition(async () => {
      const result = await deleteLastWorkoutAction();
      if (!result.ok) show({ variant: "error", title: "No se pudo borrar", description: result.error });
      else show({ variant: "info", title: result.data ? `Borrado: ${result.data.title}` : "No hay nada que borrar" });
    });
  }

  return (
    <button type="button" onClick={undo} disabled={pending} className="mb-2 flex items-center gap-1 text-xs text-zinc-400 hover:text-red-300">
      <Undo2 className="size-3.5" /> Deshacer último registro
    </button>
  );
}
