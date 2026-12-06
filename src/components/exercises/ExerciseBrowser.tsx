"use client";

import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { MUSCLE_GROUP_LABELS, MUSCLE_GROUPS, type MuscleGroup } from "@/domain/types";
import { ExerciseThumb } from "./ExerciseThumb";

interface ExerciseItem {
  id: string;
  name: string;
  type: "strength" | "cardio";
  muscleGroup: MuscleGroup;
  equipment: string;
  /** First guide image path, or null. */
  thumbnail: string | null;
}

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export function ExerciseBrowser({ exercises }: { exercises: ExerciseItem[] }) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const q = normalize(query.trim());
    const filtered = q ? exercises.filter((e) => normalize(e.name).includes(q)) : exercises;
    return MUSCLE_GROUPS.map((m) => ({ muscle: m, items: filtered.filter((e) => e.muscleGroup === m) })).filter(
      (g) => g.items.length > 0,
    );
  }, [exercises, query]);

  return (
    <div className="flex flex-col gap-4">
      <label className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
        <input
          className="input pl-9"
          placeholder="Buscar ejercicio…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Buscar ejercicio"
        />
      </label>

      {groups.length === 0 && <p className="text-sm text-zinc-400">No hay ejercicios que coincidan.</p>}

      {groups.map((g) => (
        <section key={g.muscle}>
          <h2 className="section-title">{MUSCLE_GROUP_LABELS[g.muscle]}</h2>
          <ul className="card divide-y divide-zinc-800 p-0">
            {g.items.map((e) => (
              <li key={e.id}>
                <Link href={`/ejercicios/${e.id}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-zinc-800/50">
                  <ExerciseThumb image={e.thumbnail} cardio={e.type === "cardio"} />
                  <div className="min-w-0 flex-1">
                    <p className="leading-snug font-medium">{e.name}</p>
                    {e.equipment && <p className="text-xs text-zinc-500">{e.equipment}</p>}
                  </div>
                  <ChevronRight className="size-4 text-zinc-600" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
