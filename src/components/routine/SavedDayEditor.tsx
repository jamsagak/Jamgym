"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { saveOwnRoutineDayAction } from "@/app/rutina/actions";
import { useToast } from "@/components/ui/Toast";
import type { EditableDay } from "@/domain/routineEdit";
import type { DayEditorData } from "@/server/routines/editor";
import { DayEditorCore } from "./DayEditor";

/**
 * Edits one day of a saved routine (by id), with the same editor as the active routine. Saving
 * changes only that routine: the active one and its cycle stay as they are.
 */
export function SavedDayEditor({ data }: { data: DayEditorData }) {
  const router = useRouter();
  const { show } = useToast();
  const back = `/rutina/guardadas/${data.routineId}#dia-${data.dayOfWeek}`;
  const initial = useMemo<EditableDay>(
    () => ({ dayOfWeek: data.dayOfWeek, title: data.title, exercises: data.exercises }),
    [data.dayOfWeek, data.title, data.exercises],
  );
  return (
    <DayEditorCore
      initial={initial}
      catalog={data.picker.catalog}
      equipment={data.picker.equipment}
      names={data.names}
      eyebrow={`${data.dayName} · ${data.routineName}`}
      backLabel="Rutina guardada"
      onLeave={() => router.push(back)}
      onSave={async (day) => {
        const result = await saveOwnRoutineDayAction(data.routineId, {
          dayOfWeek: day.dayOfWeek,
          title: day.title.trim(),
          exercises: day.exercises,
        });
        if (!result.ok) {
          show({ variant: "error", title: "No se pudo guardar", description: result.error });
          return false;
        }
        show({ variant: "info", title: "Rutina guardada", description: `${data.dayName}: ${result.data.title}` });
        router.push(back);
        router.refresh();
        return true;
      }}
    />
  );
}
