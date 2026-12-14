"use client";

import { Pencil, Play, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { activateSavedRoutineAction } from "@/app/actions";
import { deleteSavedRoutineAction, renameRoutineAction } from "@/app/rutina/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";

export type SavedRoutineSheet = "use" | "rename" | "delete";

/** Same limit as the server (createRoutineSchema name). */
const NAME_MAX = 80;

/**
 * The confirmation sheets of a saved routine: "Usar" (make it the active one), "Cambiar nombre"
 * and "Eliminar". `onDone` runs after a successful change (e.g. leave the routine's page).
 */
export function SavedRoutineSheets({
  routine,
  sheet,
  onClose,
  onDone,
}: {
  routine: { id: string; name: string };
  sheet: SavedRoutineSheet | null;
  onClose: () => void;
  onDone?: (done: SavedRoutineSheet) => void;
}) {
  const { show } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const finish = (done: SavedRoutineSheet) => {
    onClose();
    if (onDone) onDone(done);
    else router.refresh();
  };

  const activate = () =>
    startTransition(async () => {
      const result = await activateSavedRoutineAction(routine.id);
      if (!result.ok) {
        show({ title: result.error, variant: "error" });
        return;
      }
      show({ title: "Rutina activada", description: `${routine.name}. Empieza un ciclo nuevo esta semana.`, variant: "info" });
      finish("use");
    });

  const remove = () =>
    startTransition(async () => {
      const result = await deleteSavedRoutineAction(routine.id);
      if (!result.ok) {
        show({ title: result.error, variant: "error" });
        return;
      }
      show({ title: "Rutina eliminada", description: routine.name, variant: "info" });
      finish("delete");
    });

  const rename = (name: string) =>
    startTransition(async () => {
      const result = await renameRoutineAction(routine.id, name);
      if (!result.ok) {
        show({ title: result.error, variant: "error" });
        return;
      }
      show({ title: "Nombre cambiado", description: result.data.name, variant: "info" });
      finish("rename");
    });

  if (sheet === "use") {
    return (
      <BottomSheet
        title={`¿Usar «${routine.name}» como tu rutina?`}
        subtitle="Sustituye tu rutina activa y empieza un ciclo nuevo esta semana. La actual queda en Rutinas guardadas."
        onClose={onClose}
        footer={
          <div className="flex gap-2">
            <button type="button" className="btn-secondary flex-1" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" className="btn-primary flex-1" disabled={pending} onClick={activate}>
              <Play className="size-4" aria-hidden="true" /> Usar
            </button>
          </div>
        }
      >
        <span />
      </BottomSheet>
    );
  }

  if (sheet === "delete") {
    return (
      <BottomSheet
        title={`¿Eliminar «${routine.name}»?`}
        subtitle="Desaparece de Rutinas guardadas. Tus entrenamientos y tu racha no cambian."
        onClose={onClose}
      >
        <div className="flex flex-col gap-2 pt-1">
          <button type="button" className="btn-danger" disabled={pending} onClick={remove}>
            <Trash2 className="size-4" aria-hidden="true" /> Eliminar rutina
          </button>
          <button type="button" className="btn-neutral h-12 w-full" onClick={onClose}>
            Cancelar
          </button>
        </div>
      </BottomSheet>
    );
  }

  if (sheet === "rename") return <RenameSheet current={routine.name} pending={pending} onClose={onClose} onSave={rename} />;
  return null;
}

function RenameSheet({
  current,
  pending,
  onClose,
  onSave,
}: {
  current: string;
  pending: boolean;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const inputId = useId();
  const [name, setName] = useState(current);
  const trimmed = name.trim();
  const valid = trimmed.length >= 2 && trimmed.length <= NAME_MAX;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || pending) return;
    if (trimmed === current) return onClose();
    onSave(trimmed);
  };

  return (
    <BottomSheet title="Cambiar nombre" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4 pt-1">
        <label htmlFor={inputId} className="flex flex-col gap-1.5">
          <span className="label">Nombre de la rutina</span>
          <input
            id={inputId}
            type="text"
            required
            minLength={2}
            maxLength={NAME_MAX}
            autoComplete="off"
            enterKeyHint="done"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
          />
        </label>
        <div className="flex gap-2">
          <button type="button" className="btn-neutral flex-1" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn-primary flex-1" disabled={!valid || pending}>
            <Pencil className="size-4" aria-hidden="true" /> Guardar
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}
