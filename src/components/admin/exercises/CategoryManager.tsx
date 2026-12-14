"use client";

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { archiveCategoryAction, createCategoryAction, moveCategoryAction, renameCategoryAction } from "@/app/admin/ejercicios/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { FormError } from "@/components/ui/FormError";
import { useToast } from "@/components/ui/Toast";
import { CATEGORY_MUSCLE_GROUPS, CATEGORY_NAME_MAX } from "@/domain/exerciseCategories";
import { MUSCLE_GROUP_LABELS, type MuscleGroup } from "@/domain/types";

export interface ManagedCategory {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  isDefault: boolean;
  exerciseCount: number;
}

type Sheet = { mode: "create" } | { mode: "rename"; category: ManagedCategory } | { mode: "delete"; category: ManagedCategory } | null;

/** Admins: the library categories in display order, with create, rename, reorder and delete. */
export function CategoryManager({ categories }: { categories: ManagedCategory[] }) {
  const router = useRouter();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setSheet(null);
    setError(null);
  };

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string, inSheet: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        if (inSheet) setError(result.error);
        else show({ variant: "error", title: "No se pudo guardar", description: result.error });
        return;
      }
      if (inSheet) close();
      if (done) show({ variant: "info", title: done });
      router.refresh();
    });
  }

  // onSubmit (not a form action): React resets a form after its action, which would clear the name on an error.
  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "");
    if (sheet?.mode === "create") {
      const muscleGroup = String(form.get("muscleGroup") ?? "");
      run(() => createCategoryAction({ name, muscleGroup }), "Categoría agregada", true);
    } else if (sheet?.mode === "rename") {
      const id = sheet.category.id;
      run(() => renameCategoryAction(id, name), "Nombre cambiado", true);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <button type="button" className="btn-primary w-full" onClick={() => setSheet({ mode: "create" })}>
        <Plus className="size-4" aria-hidden="true" /> Agregar categoría
      </button>

      <ul className="list-group">
        {categories.map((c, i) => (
          <li key={c.id} className="flex min-h-14 items-center gap-1 px-4 py-3">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-headline text-[15px] break-words">{c.name}</span>
              <span className="t-meta">
                {MUSCLE_GROUP_LABELS[c.muscleGroup]} · <span className="num">{c.exerciseCount}</span> {c.exerciseCount === 1 ? "ejercicio" : "ejercicios"}
                {c.isDefault ? " · base" : ""}
              </span>
            </span>
            <button
              type="button"
              // Compact on phones (the 44 px hit area stays); disabled at the list's edges.
              className="btn-icon hit-44 size-9 disabled:opacity-40"
              aria-label={`Subir ${c.name}`}
              disabled={pending || i === 0}
              onClick={() => run(() => moveCategoryAction(c.id, "up"), "", false)}
            >
              <ArrowUp className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn-icon hit-44 size-9 disabled:opacity-40"
              aria-label={`Bajar ${c.name}`}
              disabled={pending || i === categories.length - 1}
              onClick={() => run(() => moveCategoryAction(c.id, "down"), "", false)}
            >
              <ArrowDown className="size-4" aria-hidden="true" />
            </button>
            <button type="button" className="btn-icon hit-44 size-9" aria-label={`Renombrar ${c.name}`} onClick={() => setSheet({ mode: "rename", category: c })}>
              <Pencil className="size-4" aria-hidden="true" />
            </button>
            {/* Base categories cannot be deleted (see the note below the list). */}
            {c.isDefault ? (
              <span className="size-9 shrink-0" aria-hidden="true" />
            ) : (
              <button type="button" className="btn-icon hit-44 size-9 hover:text-danger" aria-label={`Eliminar ${c.name}`} onClick={() => setSheet({ mode: "delete", category: c })}>
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="t-meta">Las categorías base (una por grupo muscular) no se pueden eliminar: son las que usan los ejercicios sin categoría. Sí puedes cambiarles el nombre.</p>

      {(sheet?.mode === "create" || sheet?.mode === "rename") && (
        <BottomSheet title={sheet.mode === "create" ? "Nueva categoría" : "Renombrar categoría"} onClose={close}>
          <form onSubmit={save} className="flex flex-col gap-4 pt-1">
            <label className="flex flex-col gap-1.5">
              <span className="label">Nombre</span>
              <input
                name="name"
                required
                minLength={2}
                maxLength={CATEGORY_NAME_MAX}
                defaultValue={sheet.mode === "rename" ? sheet.category.name : ""}
                className="input"
                placeholder="Ej: Funcional"
              />
            </label>
            {sheet.mode === "create" ? (
              <label className="flex flex-col gap-1.5">
                <span className="label">Grupo muscular base</span>
                <select name="muscleGroup" className="input" defaultValue="core">
                  {CATEGORY_MUSCLE_GROUPS.map((m) => (
                    <option key={m} value={m}>
                      {MUSCLE_GROUP_LABELS[m]}
                    </option>
                  ))}
                </select>
                <span className="t-meta">Los ejercicios de esta categoría suman a este grupo en estadísticas y experiencia.</span>
              </label>
            ) : (
              <p className="t-meta">Grupo muscular base: {MUSCLE_GROUP_LABELS[sheet.category.muscleGroup]} (no cambia).</p>
            )}
            {error && <FormError>{error}</FormError>}
            <button type="submit" disabled={pending} className="btn-primary btn-lg w-full">
              {pending ? "Guardando…" : sheet.mode === "create" ? "Agregar" : "Guardar"}
            </button>
          </form>
        </BottomSheet>
      )}

      {sheet?.mode === "delete" && (
        <BottomSheet
          title={`¿Eliminar “${sheet.category.name}”?`}
          onClose={close}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-neutral flex-1" onClick={close}>
                Volver
              </button>
              {!sheet.category.isDefault && sheet.category.exerciseCount === 0 && (
                <button
                  type="button"
                  className="btn-danger flex-1"
                  disabled={pending}
                  onClick={() => {
                    const id = sheet.category.id;
                    run(() => archiveCategoryAction(id), "Categoría eliminada", true);
                  }}
                >
                  Eliminar
                </button>
              )}
            </div>
          }
        >
          <div className="t-body flex flex-col gap-2 pb-2">
            {sheet.category.isDefault ? (
              <p>Es una categoría base: no se puede eliminar porque la usan los ejercicios sin categoría. Puedes cambiarle el nombre.</p>
            ) : sheet.category.exerciseCount > 0 ? (
              <p>
                Hay <span className="num">{sheet.category.exerciseCount}</span> {sheet.category.exerciseCount === 1 ? "ejercicio" : "ejercicios"} en esta
                categoría. Muévelos a otra categoría antes de eliminarla.
              </p>
            ) : (
              <p>La categoría deja de mostrarse. No tiene ejercicios.</p>
            )}
            {error && <FormError>{error}</FormError>}
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
