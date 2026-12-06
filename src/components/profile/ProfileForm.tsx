"use client";

import { Save } from "lucide-react";
import { useTransition } from "react";
import { updateProfileAction } from "@/app/actions";
import { useToast } from "@/components/ui/Toast";
import {
  EXPERIENCE_LABELS,
  EXPERIENCE_LEVELS,
  GOAL_LABELS,
  GOALS,
  type Experience,
  type Goal,
} from "@/domain/types";

interface ProfileValues {
  name: string;
  goal: Goal;
  experience: Experience;
  bodyweightKg: number | null;
  daysPerWeek: number;
  coachNotes: string;
}

export function ProfileForm({ profile }: { profile: ProfileValues }) {
  const { show } = useToast();
  const [pending, startTransition] = useTransition();

  function submit(formData: FormData) {
    const weight = String(formData.get("bodyweightKg") ?? "").trim();
    startTransition(async () => {
      const result = await updateProfileAction({
        name: String(formData.get("name") ?? ""),
        goal: formData.get("goal") as Goal,
        experience: formData.get("experience") as Experience,
        bodyweightKg: weight === "" ? null : Number(weight.replace(",", ".")),
        daysPerWeek: Number(formData.get("daysPerWeek")),
        coachNotes: String(formData.get("coachNotes") ?? ""),
      });
      if (result.ok) show({ variant: "info", title: "Perfil guardado" });
      else show({ variant: "error", title: "No se pudo guardar", description: result.error });
    });
  }

  return (
    <form action={submit} className="card flex flex-col gap-3">
      <h2 className="section-title mb-0">Datos del atleta</h2>
      <label className="flex flex-col gap-1">
        <span className="label">Nombre</span>
        <input name="name" defaultValue={profile.name} className="input" placeholder="Tu nombre" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="label">Objetivo</span>
          <select name="goal" defaultValue={profile.goal} className="input">
            {GOALS.map((g) => (
              <option key={g} value={g}>
                {GOAL_LABELS[g]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Experiencia</span>
          <select name="experience" defaultValue={profile.experience} className="input">
            {EXPERIENCE_LEVELS.map((e) => (
              <option key={e} value={e}>
                {EXPERIENCE_LABELS[e]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Peso corporal (kg)</span>
          <input name="bodyweightKg" inputMode="decimal" defaultValue={profile.bodyweightKg ?? ""} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Días por semana</span>
          <select name="daysPerWeek" defaultValue={profile.daysPerWeek} className="input">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="label">Notas del coach</span>
        <textarea
          name="coachNotes"
          defaultValue={profile.coachNotes}
          rows={5}
          className="input text-sm"
          placeholder="Lesiones, preferencias, observaciones… (el coach también las actualiza)"
        />
      </label>
      <button type="submit" disabled={pending} className="btn-primary">
        <Save className="size-4" /> {pending ? "Guardando…" : "Guardar perfil"}
      </button>
    </form>
  );
}
