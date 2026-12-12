"use client";

import { Archive, CopyPlus, Replace } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { copyFriendRoutineAction } from "@/app/amigos/actions";
import { BottomSheet, SheetAction } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";

/** "Copiar rutina": replace my active routine, or keep the copy as an inactive routine. */
export function CopyRoutineButton({ username, routineName }: { username: string; routineName: string }) {
  const { show } = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const copy = (mode: "replace" | "inactive") =>
    startTransition(async () => {
      const result = await copyFriendRoutineAction(username, mode);
      if (!result.ok) {
        show({ title: result.error, variant: "error" });
        return;
      }
      setOpen(false);
      const created = result.data.exercisesCreated;
      const extra =
        created === 1
          ? " Se añadió 1 ejercicio personalizado a tu biblioteca."
          : created > 1
            ? ` Se añadieron ${created} ejercicios personalizados a tu biblioteca.`
            : "";
      show({
        title: result.data.active ? "Rutina copiada y activada" : "Rutina guardada como copia",
        description: `${result.data.name}.${extra}`,
        variant: "info",
      });
      if (result.data.active) router.push("/rutina");
      else router.refresh();
    });

  return (
    <>
      <button type="button" className="btn-secondary h-12 w-full" onClick={() => setOpen(true)}>
        <CopyPlus className="size-5" strokeWidth={1.75} /> Copiar rutina
      </button>
      {open && (
        <BottomSheet
          title="Copiar rutina"
          subtitle={`${routineName}. Se copian los días, ejercicios, series y repeticiones; los pesos no: tus cargas salen de tu propio historial.`}
          onClose={() => setOpen(false)}
        >
          <div className="flex flex-col gap-1">
            <SheetAction
              icon={<Replace className="size-4" />}
              label="Usarla como mi rutina"
              detail="Sustituye tu rutina activa y empieza un ciclo nuevo. La anterior queda guardada."
              disabled={pending}
              onClick={() => copy("replace")}
            />
            <SheetAction
              icon={<Archive className="size-4" />}
              label="Guardar como copia"
              detail="Tu rutina actual no cambia."
              disabled={pending}
              onClick={() => copy("inactive")}
            />
          </div>
        </BottomSheet>
      )}
    </>
  );
}
