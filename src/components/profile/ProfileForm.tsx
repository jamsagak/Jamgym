"use client";

import { Save } from "lucide-react";
import { useState, useTransition } from "react";
import { updateProfileAction } from "@/app/actions";
import { WeekdayPicker } from "@/components/onboarding/WeekdayPicker";
import { useToast } from "@/components/ui/Toast";
import {
  ACTIVITY_LABELS,
  ACTIVITY_LEVELS,
  EQUIPMENT_ACCESS,
  EQUIPMENT_LABELS,
  EXPERIENCE_LABELS,
  EXPERIENCE_LEVELS,
  GOAL_LABELS,
  GOALS,
  SESSION_LENGTHS,
  SEX_LABELS,
  SEXES,
  type ActivityLevel,
  type EquipmentAccess,
  type Experience,
  type Goal,
  type Sex,
} from "@/domain/types";

interface ProfileValues {
  name: string;
  goal: Goal;
  experience: Experience;
  bodyweightKg: number | null;
  daysPerWeek: number;
  coachNotes: string;
  birthYear: number | null;
  sex: Sex | null;
  heightCm: number | null;
  bodyFatPct: number | null;
  activityLevel: ActivityLevel | null;
  trainingDays: number[] | null;
  sessionMinutes: number | null;
  equipmentAccess: EquipmentAccess | null;
  injuries: string | null;
}

const numOrNull = (formData: FormData, key: string): number | null => {
  const raw = String(formData.get(key) ?? "")
    .trim()
    .replace(",", ".");
  return raw === "" ? null : Number(raw);
};

const enumOrNull = <T extends string>(formData: FormData, key: string): T | null => {
  const raw = String(formData.get(key) ?? "");
  return raw === "" ? null : (raw as T);
};

export function ProfileForm({ profile }: { profile: ProfileValues }) {
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [trainingDays, setTrainingDays] = useState<number[]>(profile.trainingDays ?? []);
  const sessionOptions: number[] = [...SESSION_LENGTHS];
  if (profile.sessionMinutes !== null && !sessionOptions.includes(profile.sessionMinutes)) {
    sessionOptions.push(profile.sessionMinutes);
    sessionOptions.sort((a, b) => a - b);
  }

  function submit(formData: FormData) {
    startTransition(async () => {
      const result = await updateProfileAction({
        name: String(formData.get("name") ?? ""),
        goal: formData.get("goal") as Goal,
        experience: formData.get("experience") as Experience,
        bodyweightKg: numOrNull(formData, "bodyweightKg"),
        birthYear: numOrNull(formData, "birthYear"),
        sex: enumOrNull<Sex>(formData, "sex"),
        heightCm: numOrNull(formData, "heightCm"),
        bodyFatPct: numOrNull(formData, "bodyFatPct"),
        activityLevel: enumOrNull<ActivityLevel>(formData, "activityLevel"),
        // daysPerWeek is derived from the chosen weekdays; without weekdays keep the old value.
        trainingDays: trainingDays.length ? trainingDays : null,
        sessionMinutes: numOrNull(formData, "sessionMinutes"),
        equipmentAccess: enumOrNull<EquipmentAccess>(formData, "equipmentAccess"),
        injuries: String(formData.get("injuries") ?? "").trim() || null,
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
          <span className="label">Año de nacimiento</span>
          <input name="birthYear" inputMode="numeric" defaultValue={profile.birthYear ?? ""} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Sexo</span>
          <select name="sex" defaultValue={profile.sex ?? ""} className="input">
            <option value="">—</option>
            {SEXES.map((s) => (
              <option key={s} value={s}>
                {SEX_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Estatura (cm)</span>
          <input name="heightCm" inputMode="decimal" defaultValue={profile.heightCm ?? ""} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Peso corporal (kg)</span>
          <input name="bodyweightKg" inputMode="decimal" defaultValue={profile.bodyweightKg ?? ""} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">% grasa (opcional)</span>
          <input name="bodyFatPct" inputMode="decimal" defaultValue={profile.bodyFatPct ?? ""} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Actividad diaria</span>
          <select name="activityLevel" defaultValue={profile.activityLevel ?? ""} className="input">
            <option value="">—</option>
            {ACTIVITY_LEVELS.map((a) => (
              <option key={a} value={a}>
                {ACTIVITY_LABELS[a]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Duración de sesión</span>
          <select name="sessionMinutes" defaultValue={profile.sessionMinutes ?? ""} className="input">
            <option value="">—</option>
            {sessionOptions.map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Material</span>
          <select name="equipmentAccess" defaultValue={profile.equipmentAccess ?? ""} className="input">
            <option value="">—</option>
            {EQUIPMENT_ACCESS.map((e) => (
              <option key={e} value={e}>
                {EQUIPMENT_LABELS[e]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="label">Días de entrenamiento</span>
        <WeekdayPicker value={trainingDays} onChange={setTrainingDays} />
        <span className="text-xs text-zinc-500">
          {trainingDays.length
            ? `${trainingDays.length} ${trainingDays.length === 1 ? "día" : "días"} por semana`
            : `Sin días elegidos (ahora: ${profile.daysPerWeek} por semana)`}
        </span>
      </div>
      <label className="flex flex-col gap-1">
        <span className="label">Lesiones o limitaciones</span>
        <textarea name="injuries" defaultValue={profile.injuries ?? ""} rows={2} maxLength={1000} className="input text-sm" />
      </label>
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
