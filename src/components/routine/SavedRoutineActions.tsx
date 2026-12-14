"use client";

import { Pencil, Play, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SavedRoutineSheets, type SavedRoutineSheet } from "./SavedRoutineSheets";

/** A saved routine's page actions: use it, rename it or delete it (each one confirmed in a sheet). */
export function SavedRoutineActions({ routine }: { routine: { id: string; name: string } }) {
  const router = useRouter();
  const [sheet, setSheet] = useState<SavedRoutineSheet | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button type="button" className="btn-primary" onClick={() => setSheet("use")}>
        <Play className="size-4" aria-hidden="true" /> Usar esta rutina
      </button>
      <div className="flex gap-2">
        <button type="button" className="btn-secondary flex-1" onClick={() => setSheet("rename")}>
          <Pencil className="size-4" aria-hidden="true" /> Cambiar nombre
        </button>
        <button type="button" className="btn-danger-quiet flex-1" onClick={() => setSheet("delete")}>
          <Trash2 className="size-4" aria-hidden="true" /> Eliminar
        </button>
      </div>
      <SavedRoutineSheets
        key={sheet ?? "none"}
        routine={routine}
        sheet={sheet}
        onClose={() => setSheet(null)}
        onDone={(done) => {
          if (done === "rename") router.refresh();
          else {
            router.push("/rutina");
            router.refresh();
          }
        }}
      />
    </div>
  );
}
