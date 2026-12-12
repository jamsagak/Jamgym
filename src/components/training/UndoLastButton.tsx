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
    if (!window.confirm("¿Borrar el último registro? Si es un entrenamiento guiado, solo se borra el último ejercicio. Esta acción no se puede deshacer.")) return;
    startTransition(async () => {
      const result = await deleteLastWorkoutAction();
      if (!result.ok) show({ variant: "error", title: "No se pudo borrar", description: result.error });
      else if (!result.data) show({ variant: "info", title: "No hay nada que borrar" });
      else if (result.data.partial)
        show({ variant: "info", title: `Borrado: ${result.data.exercises.join(", ")}`, description: `Del entrenamiento "${result.data.title}"` });
      else show({ variant: "info", title: `Borrado: ${result.data.title}` });
    });
  }

  return (
    <button type="button" onClick={undo} disabled={pending} className="t-meta hit-44 -my-2 flex items-center gap-1 hover:text-danger">
      <Undo2 className="size-3.5" aria-hidden="true" /> Deshacer último registro
    </button>
  );
}
