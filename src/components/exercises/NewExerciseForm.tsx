"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createExerciseAction } from "@/app/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useToast } from "@/components/ui/Toast";
import { MUSCLE_GROUP_LABELS, MUSCLE_GROUPS, type ExerciseType, type MuscleGroup } from "@/domain/types";

export function NewExerciseForm() {
  const router = useRouter();
  const { show } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [type, setType] = useState<ExerciseType>("strength");

  function submit(formData: FormData) {
    const num = (key: string) => {
      const v = String(formData.get(key) ?? "").trim();
      return v === "" ? undefined : Number(v.replace(",", "."));
    };
    const muscleGroup = (type === "cardio" ? "cardio" : formData.get("muscleGroup")) as MuscleGroup;
    startTransition(async () => {
      const result = await createExerciseAction({
        name: String(formData.get("name") ?? ""),
        type,
        muscleGroup,
        equipment: String(formData.get("equipment") ?? ""),
        repMin: type === "strength" ? num("repMin") : undefined,
        repMax: type === "strength" ? num("repMax") : undefined,
        incrementKg: type === "strength" ? num("incrementKg") : undefined,
      });
      if (!result.ok) {
        show({ variant: "error", title: "No se pudo crear", description: result.error });
        return;
      }
      show({
        variant: "info",
        title: result.data.alreadyExisted ? "Ese ejercicio ya existía" : "Ejercicio creado",
      });
      setOpen(false);
      router.push(`/ejercicios/${result.data.id}`);
    });
  }

  return (
    <>
      <button type="button" className="btn-icon hover:text-ink" aria-label="Nuevo ejercicio" title="Nuevo ejercicio" onClick={() => setOpen(true)}>
        <Plus className="size-5" aria-hidden="true" />
      </button>
      {open && (
        <BottomSheet title="Nuevo ejercicio" onClose={() => setOpen(false)}>
          <form action={submit} className="flex flex-col gap-4 pt-1">
            <label className="flex flex-col gap-1.5">
              <span className="label">Nombre</span>
              <input name="name" required minLength={2} className="input" placeholder="Ej: Press de banca inclinado" />
            </label>
            <SegmentedControl
              label="Tipo de ejercicio"
              mode="toggle"
              active={type}
              onChange={(key) => setType(key as ExerciseType)}
              items={[
                { key: "strength", label: "Fuerza" },
                { key: "cardio", label: "Cardio" },
              ]}
            />
            {type === "strength" && (
              <>
                <label className="flex flex-col gap-1.5">
                  <span className="label">Grupo muscular</span>
                  <select name="muscleGroup" className="input" defaultValue="chest">
                    {MUSCLE_GROUPS.filter((m) => m !== "cardio").map((m) => (
                      <option key={m} value={m}>
                        {MUSCLE_GROUP_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="label">Reps mín</span>
                    <input name="repMin" inputMode="numeric" className="input num" placeholder="8" />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="label">Reps máx</span>
                    <input name="repMax" inputMode="numeric" className="input num" placeholder="12" />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="label">Salto kg</span>
                    <input name="incrementKg" inputMode="decimal" className="input num" placeholder="auto" />
                  </label>
                </div>
              </>
            )}
            <label className="flex flex-col gap-1.5">
              <span className="label">Equipo (opcional)</span>
              <input name="equipment" className="input" placeholder="Barra, mancuernas, máquina…" />
            </label>
            <button type="submit" disabled={pending} className="btn-primary btn-lg mt-1 w-full">
              {pending ? "Creando…" : "Crear ejercicio"}
            </button>
          </form>
        </BottomSheet>
      )}
    </>
  );
}
