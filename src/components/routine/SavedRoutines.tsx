"use client";

import { Archive, Ellipsis, Pencil, Play, SquarePen, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BottomSheet, SheetAction } from "@/components/routine/BottomSheet";
import { SavedRoutineSheets, type SavedRoutineSheet } from "@/components/routine/SavedRoutineSheets";
import { formatDayLabel } from "@/domain/dates";
import type { SavedRoutine } from "@/server/routines/service";

/**
 * "Rutinas guardadas": inactive routines (e.g. copies of a friend's routine). Each one opens its
 * page (days, edit a day); "Usar" makes it the active one and the menu renames or deletes it.
 */
export function SavedRoutines({ routines }: { routines: SavedRoutine[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<SavedRoutine | null>(null);
  const [sheet, setSheet] = useState<SavedRoutineSheet | "menu" | null>(null);
  if (!routines.length) return null;

  const open = (r: SavedRoutine, next: SavedRoutineSheet | "menu") => {
    setSelected(r);
    setSheet(next);
  };
  const close = () => setSheet(null);

  return (
    <section>
      <h2 className="t-label mb-3 font-sans">Rutinas guardadas</h2>
      <ul className="list-group">
        {routines.map((r) => (
          <li key={r.id} className="flex min-h-16 items-center gap-2 py-2 pr-2 pl-4">
            <Link href={`/rutina/guardadas/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3 py-1">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-tint text-ink-2" aria-hidden="true">
                <Archive className="size-5" strokeWidth={1.75} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="t-headline block truncate text-[15px]">{r.name}</span>
                <span className="t-meta block truncate">
                  <span className="num">{r.days}</span> {r.days === 1 ? "día" : "días"} · {formatDayLabel(r.createdOn, "short")}
                  {r.copiedFrom && <> · copiada de @{r.copiedFrom}</>}
                  {r.fromTrainer && <> · de tu entrenador{r.trainerName ? ` ${r.trainerName}` : ""}</>}
                </span>
              </span>
            </Link>
            <button type="button" aria-label={`Usar ${r.name}`} className="btn-secondary btn-sm shrink-0" onClick={() => open(r, "use")}>
              <Play className="size-4" aria-hidden="true" /> Usar
            </button>
            <button type="button" aria-label={`Más opciones de ${r.name}`} className="btn-icon hit-44 shrink-0" onClick={() => open(r, "menu")}>
              <Ellipsis className="size-5" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>

      {selected && sheet === "menu" && (
        <BottomSheet title={selected.name} onClose={close}>
          <div className="flex flex-col gap-1 pb-1">
            <SheetAction
              icon={<SquarePen className="size-5" aria-hidden="true" />}
              label="Ver y editar"
              detail="Cambia los ejercicios de cada día"
              onClick={() => {
                close();
                router.push(`/rutina/guardadas/${selected.id}`);
              }}
            />
            <SheetAction icon={<Pencil className="size-5" aria-hidden="true" />} label="Cambiar nombre" onClick={() => setSheet("rename")} />
            <SheetAction icon={<Trash2 className="size-5" aria-hidden="true" />} label="Eliminar" danger onClick={() => setSheet("delete")} />
          </div>
        </BottomSheet>
      )}
      {selected && sheet !== "menu" && (
        <SavedRoutineSheets key={`${selected.id}:${sheet}`} routine={selected} sheet={sheet} onClose={close} />
      )}
    </section>
  );
}
