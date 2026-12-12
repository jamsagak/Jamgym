"use client";

import { Save } from "lucide-react";
import { useState, useTransition } from "react";
import { updateProfileAction } from "@/app/actions";
import { WeekdayPicker } from "@/components/onboarding/WeekdayPicker";
import { equipmentAccessFromItems, equipmentItemsFromAccess } from "@/domain/equipment";
import { describeGoalCombination, GOAL_ORDER, normalizeGoals, resolvePrimaryGoal } from "@/domain/goals";
import { useToast } from "@/components/ui/Toast";
import {
  ACTIVITY_LABELS,
  ACTIVITY_LEVELS,
  EQUIPMENT_ITEM_LABELS,
  EQUIPMENT_ITEMS,
  EQUIPMENT_LABELS,
  EXPERIENCE_LABELS,
  EXPERIENCE_LEVELS,
  FOCUS_AREA_LABELS,
  FOCUS_AREAS,
  GOAL_LABELS,
  MOTIVATION_LABELS,
  MOTIVATIONS,
  SESSION_LENGTHS,
  SEX_LABELS,
  SEXES,
  type ActivityLevel,
  type EquipmentAccess,
  type EquipmentItem,
  type Experience,
  type FocusArea,
  type Goal,
  type Motivation,
  type Sex,
} from "@/domain/types";

interface ProfileValues {
  name: string;
  /** Every chosen goal (the primary one is derived on the server). */
  goals: Goal[];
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
  equipment: EquipmentItem[] | null;
  motivations: Motivation[] | null;
  focusAreas: FocusArea[] | null;
  targetWeightKg: number | null;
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
  const [equipment, setEquipment] = useState<EquipmentItem[]>(profile.equipment ?? equipmentItemsFromAccess(profile.equipmentAccess));
  const [motivations, setMotivations] = useState<Motivation[]>(profile.motivations ?? []);
  const [focusAreas, setFocusAreas] = useState<FocusArea[]>(profile.focusAreas ?? []);
  const [goals, setGoals] = useState<Goal[]>(normalizeGoals(profile.goals));

  const toggleEquipment = (item: EquipmentItem) => {
    if (item === "full_gym") return setEquipment(equipment.includes("full_gym") ? [] : [...EQUIPMENT_ITEMS]);
    const without: EquipmentItem[] = equipment.filter((i) => i !== "full_gym");
    const next = without.includes(item) ? without.filter((i) => i !== item) : [...without, item];
    setEquipment(EQUIPMENT_ITEMS.filter((i) => next.includes(i)));
  };
  const toggleFocus = (area: FocusArea) => {
    if (area === "full_body") return setFocusAreas(focusAreas.includes("full_body") ? [] : ["full_body"]);
    const without = focusAreas.filter((a) => a !== "full_body");
    setFocusAreas(without.includes(area) ? without.filter((a) => a !== area) : [...without, area]);
  };
  const sessionOptions: number[] = [...SESSION_LENGTHS];
  if (profile.sessionMinutes !== null && !sessionOptions.includes(profile.sessionMinutes)) {
    sessionOptions.push(profile.sessionMinutes);
    sessionOptions.sort((a, b) => a - b);
  }

  function submit(formData: FormData) {
    startTransition(async () => {
      const result = await updateProfileAction({
        name: String(formData.get("name") ?? ""),
        goals,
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
        // equipmentAccess is derived from the equipment list on the server.
        equipment: equipment.length ? equipment : null,
        motivations,
        focusAreas,
        targetWeightKg: numOrNull(formData, "targetWeightKg"),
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
        <span className="text-xs text-zinc-500">Para ti y tu coach. Tus amigos ven el nombre de «Tu usuario».</span>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="col-span-2 flex flex-col gap-1">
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
          <span className="label">Peso objetivo (kg)</span>
          <input name="targetWeightKg" inputMode="decimal" defaultValue={profile.targetWeightKg ?? ""} className="input" />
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
      </div>
      <ChipGroup
        label="Objetivos"
        options={GOAL_ORDER.map((g) => [g, GOAL_LABELS[g]] as const)}
        selected={goals}
        onToggle={(g) => setGoals(normalizeGoals(goals.includes(g) ? goals.filter((x) => x !== g) : [...goals, g]))}
        hint={
          goals.length
            ? (describeGoalCombination(goals) ?? `Objetivo principal: ${GOAL_LABELS[resolvePrimaryGoal(goals)]}`)
            : "Elige al menos un objetivo."
        }
        hintTone={goals.length ? "muted" : "warning"}
      />
      <ChipGroup
        label="Material disponible"
        options={EQUIPMENT_ITEMS.map((i) => [i, EQUIPMENT_ITEM_LABELS[i]] as const)}
        selected={equipment}
        onToggle={toggleEquipment}
        hint={equipment.length ? `Nivel: ${EQUIPMENT_LABELS[equipmentAccessFromItems(equipment)]}` : "Sin material elegido"}
      />
      <ChipGroup
        label="Áreas de enfoque"
        options={FOCUS_AREAS.map((a) => [a, FOCUS_AREA_LABELS[a]] as const)}
        selected={focusAreas}
        onToggle={toggleFocus}
      />
      <ChipGroup
        label="Lo que te motiva"
        options={MOTIVATIONS.map((m) => [m, MOTIVATION_LABELS[m]] as const)}
        selected={motivations}
        onToggle={(m) => setMotivations(motivations.includes(m) ? motivations.filter((x) => x !== m) : [...motivations, m])}
      />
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
      <button type="submit" disabled={pending || goals.length === 0} className="btn-primary">
        <Save className="size-4" /> {pending ? "Guardando…" : "Guardar perfil"}
      </button>
    </form>
  );
}

/** Multi-select as toggle chips (real checkboxes, keyboard friendly). */
function ChipGroup<T extends string>({
  label,
  options,
  selected,
  onToggle,
  hint,
  hintTone = "muted",
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  selected: T[];
  onToggle: (value: T) => void;
  hint?: string;
  hintTone?: "muted" | "warning";
}) {
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label={label}>
      <span className="label">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([value, text]) => (
          <label
            key={value}
            className="cursor-pointer rounded-full border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-300 transition has-[:checked]:border-lime-400 has-[:checked]:bg-lime-400/10 has-[:checked]:text-zinc-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lime-400/40"
          >
            <input type="checkbox" className="sr-only" checked={selected.includes(value)} onChange={() => onToggle(value)} />
            {text}
          </label>
        ))}
      </div>
      {hint && (
        <span className={`text-xs ${hintTone === "warning" ? "text-amber-300" : "text-zinc-500"}`} aria-live="polite">
          {hint}
        </span>
      )}
    </div>
  );
}
