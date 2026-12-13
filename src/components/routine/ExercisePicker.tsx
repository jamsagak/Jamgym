"use client";

import { Search, SearchX } from "lucide-react";
import { useMemo, useState } from "react";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { EmptyState } from "@/components/ui/EmptyState";
import { browseCatalog, isCompatible, rankAlternatives, searchCatalog } from "@/domain/exerciseAlternatives";
import { MUSCLE_GROUP_LABELS, type EquipmentItem } from "@/domain/types";
import type { PickerExercise } from "@/server/routines/editor";
import { BottomSheet } from "./BottomSheet";

/**
 * Replace / add picker. With a target ("Reemplazar") it suggests ranked alternatives
 * (same muscle, compatible equipment, same type, similar movement); without one
 * ("Agregar") it lists the compatible catalog by muscle group. The search box always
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
      <label className="sticky top-0 z-10 -mx-5 block bg-overlay px-5 pb-3">
        <span className="sr-only">Buscar ejercicio</span>
        <span className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-dim" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar en todos los ejercicios"
            enterKeyHint="search"
            className="input pl-11"
          />
        </span>
      </label>

      {heading && <p className="label mb-2">{heading}</p>}
      {list.length === 0 ? (
        <EmptyState
          compact
          icon={SearchX}
          title="Sin resultados"
          body={searching ? "No hay ejercicios con ese nombre." : "No hay alternativas parecidas con tu material. Prueba a buscar."}
        />
      ) : (
        <ul className="flex flex-col">
          {list.map((e, i) => {
            const prev = list[i - 1];
            const groupHeader = !searching && !target && e.muscleGroup !== prev?.muscleGroup;
            const compatible = isCompatible(e, equipment);
            return (
              <li key={e.id}>
                {groupHeader && <p className="label mt-4 mb-2">{MUSCLE_GROUP_LABELS[e.muscleGroup]}</p>}
                <button
                  type="button"
                  onClick={() => onPick(e)}
                  className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-control px-2 py-2 text-left transition duration-(--dur-fast) hover:bg-raised active:bg-raised"
                >
                  <ExerciseThumb image={e.thumbnail} cardio={e.type === "cardio"} size="md" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="t-headline text-[15px] leading-snug">{e.name}</span>
                    <span className="t-meta">
                      {e.equipment || "Sin material"} · {MUSCLE_GROUP_LABELS[e.muscleGroup]}
                    </span>
                    {!compatible && <span className="t-meta text-xs text-warning">Necesita material que no marcaste</span>}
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
