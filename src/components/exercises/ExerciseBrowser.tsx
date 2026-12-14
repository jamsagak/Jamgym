"use client";

import { Search, SearchX, X } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterChips } from "@/components/ui/FilterChips";
import { ListRow } from "@/components/ui/ListRow";
import { groupByCategory } from "@/domain/exerciseCategories";
import type { MuscleGroup } from "@/domain/types";
import { ExerciseThumb } from "./ExerciseThumb";

interface ExerciseItem {
  id: string;
  name: string;
  type: "strength" | "cardio";
  muscleGroup: MuscleGroup;
  equipment: string;
  /** NULL: the default category of its muscle group. */
  categoryId: string | null;
  /** Thumbnail URL (exerciseThumbnail), or null. */
  thumbnail: string | null;
}

interface CategoryItem {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  sortOrder: number;
  isDefault: boolean;
  /** Section id ("grupo-chest" for defaults, so older links keep working). */
  anchor: string;
}

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Search bar height (pt-2 + 48px input + pb-3): group headers stick right under it. */
const STICKY_HEADER = "top-[calc(env(safe-area-inset-top)+4.25rem)] scroll-mt-[calc(env(safe-area-inset-top)+4.25rem)]";

/** /ejercicios: search plus the library grouped by category (in the admins' order), with jump chips. */
export function ExerciseBrowser({ exercises, categories }: { exercises: ExerciseItem[]; categories: CategoryItem[] }) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const q = normalize(query.trim());
    const filtered = q ? exercises.filter((e) => normalize(e.name).includes(q)) : exercises;
    return groupByCategory(filtered, categories);
  }, [exercises, categories, query]);

  return (
    <div className="flex flex-col gap-6">
      {/* Direct child of the list wrapper, so it stays stuck while every group scrolls by. */}
      <div className="sticky top-[env(safe-area-inset-top)] z-10 -mx-4 -mt-2 glass-bar px-4 pt-2 pb-3 backdrop-blur-xl">
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-dim" aria-hidden="true" />
          <input
            className="input pr-12 pl-11"
            placeholder="Buscar ejercicio…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar ejercicio"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Borrar búsqueda"
              className="btn-icon hit-44 absolute top-1/2 right-1.5 size-9 -translate-y-1/2"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </label>
      </div>
      {groups.length > 1 && (
        <div className="-mt-5">
          <FilterChips
            label="Ir a una categoría"
            active=""
            items={groups.map((g) => ({ key: g.category.id, label: g.category.name, href: `#${g.category.anchor}` }))}
          />
        </div>
      )}

      {groups.length === 0 && (
        <div className="card">
          <EmptyState compact icon={SearchX} title="Sin resultados" body="No hay ejercicios que coincidan." />
        </div>
      )}

      {groups.map((g) => (
        <section key={g.category.id} aria-labelledby={g.category.anchor}>
          <h2
            id={g.category.anchor}
            className={`t-label sticky z-[5] -mx-4 mb-1 bg-canvas/85 px-4 py-2 font-sans backdrop-blur-xl ${STICKY_HEADER}`}
          >
            {g.category.name} <span className="num font-normal text-faint">{g.items.length}</span>
          </h2>
          <ul className="list-group">
            {g.items.map((e) => (
              <li key={e.id}>
                <ListRow
                  href={`/ejercicios/${e.id}`}
                  leading={<ExerciseThumb image={e.thumbnail} cardio={e.type === "cardio"} size="md" />}
                  title={e.name}
                  subtitle={e.equipment || undefined}
                  chevron
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
