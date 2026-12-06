"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { browseCatalog, isCompatible, rankAlternatives, searchCatalog } from "@/domain/exerciseAlternatives";
import { MUSCLE_GROUP_LABELS, type EquipmentItem } from "@/domain/types";
import type { PickerExercise } from "@/server/routines/editor";
import { BottomSheet } from "./BottomSheet";

/**
 * Replace / add picker. With a target ("Reemplazar") it suggests ranked alternatives
 * (same muscle, compatible equipment, same type, similar movement); without one
 * ("Añadir") it lists the compatible catalog by muscle group. The search box always
 * covers every exercise (incompatible ones are flagged, not hidden).
 */
export function ExercisePicker({
  title,
  target,
  catalog,
  equipment,
  excludeIds,
  onPick,
  onClose,
}: {
  title: string;
  target?: PickerExercise | null;
  catalog: PickerExercise[];
  equipment: EquipmentItem[] | null;
  /** Exercises already in the day (never offered). */
  excludeIds: string[];
  onPick: (exercise: PickerExercise) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const available = useMemo(() => {
    const exclude = new Set(excludeIds);
    return catalog.filter((c) => !exclude.has(c.id));
  }, [catalog, excludeIds]);

  const searching = query.trim().length > 0;
  const results = useMemo(() => (searching ? searchCatalog(available, query, 40) : []), [available, query, searching]);
  const suggestions = useMemo(
    () => (target ? rankAlternatives(target, available, { equipment, limit: 12 }) : browseCatalog(available, { equipment })),
    [available, equipment, target],
  );

  const list = searching ? results : suggestions;
  let heading: string;
  if (searching) heading = results.length ? `${results.length} resultado${results.length === 1 ? "" : "s"}` : "";
  else if (target) heading = "Alternativas recomendadas";
  else heading = "Con tu material";

  return (
    <BottomSheet title={title} subtitle={target ? `En lugar de ${target.name}` : undefined} onClose={onClose} tall>
      <label className="sticky top-0 z-10 -mx-5 block bg-zinc-900 px-5 pb-3">
        <span className="sr-only">Buscar ejercicio</span>
        <span className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar en todos los ejercicios"
            enterKeyHint="search"
            className="input h-11 pl-9"
          />
        </span>
      </label>

      {heading && <p className="label mb-1">{heading}</p>}
      {list.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-400">
          {searching ? "No hay ejercicios con ese nombre." : "No hay alternativas parecidas con tu material. Prueba a buscar."}
        </p>
      ) : (
        <ul className="flex flex-col">
          {list.map((e, i) => {
            const prev = list[i - 1];
            const groupHeader = !searching && !target && e.muscleGroup !== prev?.muscleGroup;
            const compatible = isCompatible(e, equipment);
            return (
              <li key={e.id}>
                {groupHeader && <p className="label mt-3 mb-1">{MUSCLE_GROUP_LABELS[e.muscleGroup]}</p>}
                <button
                  type="button"
                  onClick={() => onPick(e)}
                  className="flex w-full items-center gap-3 rounded-xl px-1 py-2 text-left transition hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-lime-300/70 focus-visible:outline-none"
                >
                  <ExerciseThumb image={e.thumbnail} cardio={e.type === "cardio"} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm leading-snug font-medium">{e.name}</span>
                    <span className="text-xs text-zinc-400">
                      {e.equipment || "Sin material"} · {MUSCLE_GROUP_LABELS[e.muscleGroup]}
                    </span>
                    {!compatible && <span className="text-xs text-amber-300">Necesita material que no marcaste</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </BottomSheet>
  );
}
