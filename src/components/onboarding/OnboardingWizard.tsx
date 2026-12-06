"use client";

import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { completeOnboardingAction } from "@/app/actions";
import { ProgressBar } from "@/components/game/ProgressBar";
import { useToast } from "@/components/ui/Toast";
import { buildTrainingGuidelines } from "@/domain/bodyMetrics";
import {
  ACTIVITY_DESCRIPTIONS,
  ACTIVITY_LABELS,
  ACTIVITY_LEVELS,
  EQUIPMENT_ACCESS,
  EQUIPMENT_DESCRIPTIONS,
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
import { GuidelinesSummary } from "./GuidelinesSummary";
import { WeekdayPicker } from "./WeekdayPicker";

export interface OnboardingValues {
  name: string;
  birthYear: string;
  sex: Sex | "";
  heightCm: string;
  bodyweightKg: string;
  bodyFatPct: string;
  activityLevel: ActivityLevel | "";
  goal: Goal;
  experience: Experience;
  trainingDays: number[];
  sessionMinutes: number;
  equipmentAccess: EquipmentAccess | "";
  injuries: string;
}

const STEPS = ["Sobre ti", "Tu día a día", "Tu objetivo", "Tu horario", "Material y lesiones", "Tu plan"] as const;

const GOAL_HINTS: Record<Goal, string> = {
  hypertrophy: "Ganar músculo y volumen.",
  strength: "Levantar más peso en los básicos.",
  fat_loss: "Perder grasa manteniendo el músculo.",
  general: "Sentirme mejor, con más energía y salud.",
};

const EXPERIENCE_HINTS: Record<Experience, string> = {
  beginner: "Nunca he entrenado o llevo menos de 6 meses.",
  intermediate: "Entreno con constancia desde hace 6 meses a 2 años.",
  advanced: "Más de 2 años entrenando en serio.",
};

const num = (s: string): number | null => {
  const t = s.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

function validate(step: number, v: OnboardingValues, currentYear: number): string | null {
  if (step === 0) {
    if (!v.name.trim()) return "Dinos cómo te llamas.";
    const year = num(v.birthYear);
    if (year === null || year < 1900 || year > currentYear - 12) return "Revisa tu año de nacimiento.";
    if (!v.sex) return "Elige una opción de sexo (solo se usa para los cálculos).";
    const h = num(v.heightCm);
    if (h === null || h < 100 || h > 250) return "Revisa tu estatura (en cm).";
    const w = num(v.bodyweightKg);
    if (w === null || w < 20 || w > 400) return "Revisa tu peso (en kg).";
    const bf = num(v.bodyFatPct);
    if (v.bodyFatPct.trim() && (bf === null || bf < 3 || bf > 70)) return "El % de grasa debe estar entre 3 y 70 (o déjalo vacío).";
  }
  if (step === 1 && !v.activityLevel) return "Elige tu nivel de actividad.";
  if (step === 3 && v.trainingDays.length === 0) return "Elige al menos un día para entrenar.";
  if (step === 4 && !v.equipmentAccess) return "Elige a qué material tienes acceso.";
  return null;
}

export function OnboardingWizard({ initial, currentYear }: { initial: OnboardingValues; currentYear: number }) {
  const router = useRouter();
  const { show } = useToast();
  const [values, setValues] = useState<OnboardingValues>(initial);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const last = STEPS.length - 1;

  const set = <K extends keyof OnboardingValues>(key: K, value: OnboardingValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setError(null);
  };

  const guidelines = useMemo(
    () =>
      step === last
        ? buildTrainingGuidelines(
            {
              birthYear: num(values.birthYear),
              sex: values.sex || null,
              heightCm: num(values.heightCm),
              weightKg: num(values.bodyweightKg),
              bodyFatPct: num(values.bodyFatPct),
              activityLevel: values.activityLevel || null,
              goal: values.goal,
              experience: values.experience,
              daysPerWeek: values.trainingDays.length,
              sessionMinutes: values.sessionMinutes,
              injuries: values.injuries,
            },
            currentYear,
          )
        : null,
    [step, last, values, currentYear],
  );

  function next() {
    const problem = validate(step, values, currentYear);
    if (problem) return setError(problem);
    setError(null);
    setStep((s) => Math.min(last, s + 1));
  }

  function submit() {
    for (let s = 0; s < last; s++) {
      const problem = validate(s, values, currentYear);
      if (problem) {
        setStep(s);
        return setError(problem);
      }
    }
    startTransition(async () => {
      const result = await completeOnboardingAction({
        name: values.name,
        birthYear: num(values.birthYear) ?? 0,
        sex: values.sex as Sex,
        heightCm: num(values.heightCm) ?? 0,
        bodyweightKg: num(values.bodyweightKg) ?? 0,
        bodyFatPct: num(values.bodyFatPct),
        activityLevel: values.activityLevel as ActivityLevel,
        goal: values.goal,
        experience: values.experience,
        trainingDays: values.trainingDays,
        sessionMinutes: values.sessionMinutes,
        equipmentAccess: values.equipmentAccess as EquipmentAccess,
        injuries: values.injuries,
      });
      if (result.ok) router.push(result.data.next);
      else show({ variant: "error", title: "No se pudo guardar", description: result.error });
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="mb-1.5 flex justify-between text-xs font-medium text-zinc-400">
          <span className="text-lime-300">{STEPS[step]}</span>
          <span>
            Paso {step + 1} de {STEPS.length}
          </span>
        </div>
        <ProgressBar ratio={(step + 1) / STEPS.length} />
      </div>

      <div className="card flex flex-col gap-4">
        {step === 0 && (
          <>
            <Field label="Nombre">
              <input value={values.name} onChange={(e) => set("name", e.target.value)} className="input" placeholder="¿Cómo te llamas?" autoComplete="given-name" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Año de nacimiento">
                <input value={values.birthYear} onChange={(e) => set("birthYear", e.target.value)} inputMode="numeric" className="input" placeholder="1990" />
              </Field>
              <Field label="Sexo" group>
                <div className="grid grid-cols-2 gap-1.5">
                  {SEXES.map((s) => (
                    <Choice key={s} active={values.sex === s} onClick={() => set("sex", s)} compact>
                      {SEX_LABELS[s]}
                    </Choice>
                  ))}
                </div>
              </Field>
              <Field label="Estatura (cm)">
                <input value={values.heightCm} onChange={(e) => set("heightCm", e.target.value)} inputMode="decimal" className="input" placeholder="170" />
              </Field>
              <Field label="Peso (kg)">
                <input value={values.bodyweightKg} onChange={(e) => set("bodyweightKg", e.target.value)} inputMode="decimal" className="input" placeholder="70" />
              </Field>
            </div>
            <Field label="% de grasa corporal (opcional)">
              <input value={values.bodyFatPct} onChange={(e) => set("bodyFatPct", e.target.value)} inputMode="decimal" className="input" placeholder="Déjalo vacío si no lo sabes" />
              <span className="text-xs text-zinc-500">
                Solo si te lo han medido (báscula de bioimpedancia, plicómetro o DEXA). Afina las calorías y la proteína.
              </span>
            </Field>
            <p className="text-xs text-zinc-500">El sexo se usa solo para las fórmulas de energía.</p>
          </>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-zinc-300">Sin contar el entrenamiento, ¿cómo es tu día a día?</p>
            {ACTIVITY_LEVELS.map((a) => (
              <Choice key={a} active={values.activityLevel === a} onClick={() => set("activityLevel", a)}>
                <span className="font-semibold">{ACTIVITY_LABELS[a]}</span>
                <span className="text-sm text-zinc-400">{ACTIVITY_DESCRIPTIONS[a]}</span>
              </Choice>
            ))}
          </div>
        )}

        {step === 2 && (
          <>
            <div className="flex flex-col gap-2">
              <span className="label">¿Qué quieres conseguir?</span>
              {GOALS.map((g) => (
                <Choice key={g} active={values.goal === g} onClick={() => set("goal", g)}>
                  <span className="font-semibold">{GOAL_LABELS[g]}</span>
                  <span className="text-sm text-zinc-400">{GOAL_HINTS[g]}</span>
                </Choice>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <span className="label">Tu experiencia</span>
              {EXPERIENCE_LEVELS.map((x) => (
                <Choice key={x} active={values.experience === x} onClick={() => set("experience", x)}>
                  <span className="font-semibold">{EXPERIENCE_LABELS[x]}</span>
                  <span className="text-sm text-zinc-400">{EXPERIENCE_HINTS[x]}</span>
                </Choice>
              ))}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <Field label="¿Qué días puedes entrenar?" group>
              <WeekdayPicker value={values.trainingDays} onChange={(days) => set("trainingDays", days)} />
              <span className="text-xs text-zinc-500">
                {values.trainingDays.length} {values.trainingDays.length === 1 ? "día" : "días"} por semana
              </span>
            </Field>
            <Field label="¿Cuánto dura cada sesión?" group>
              <div className="grid grid-cols-4 gap-1.5">
                {SESSION_LENGTHS.map((m) => (
                  <Choice key={m} active={values.sessionMinutes === m} onClick={() => set("sessionMinutes", m)} compact>
                    {m} min
                  </Choice>
                ))}
              </div>
            </Field>
          </>
        )}

        {step === 4 && (
          <>
            <div className="flex flex-col gap-2">
              <span className="label">¿Dónde entrenas?</span>
              {EQUIPMENT_ACCESS.map((e) => (
                <Choice key={e} active={values.equipmentAccess === e} onClick={() => set("equipmentAccess", e)}>
                  <span className="font-semibold">{EQUIPMENT_LABELS[e]}</span>
                  <span className="text-sm text-zinc-400">{EQUIPMENT_DESCRIPTIONS[e]}</span>
                </Choice>
              ))}
            </div>
            <Field label="Lesiones o limitaciones (opcional)">
              <textarea
                value={values.injuries}
                onChange={(e) => set("injuries", e.target.value)}
                rows={3}
                maxLength={1000}
                className="input text-sm"
                placeholder="Ej.: me molesta la rodilla derecha al hacer sentadilla profunda"
              />
            </Field>
          </>
        )}

        {step === last && guidelines && (
          <>
            <p className="flex items-center gap-2 text-sm text-zinc-300">
              <Sparkles className="size-4 text-lime-300" /> ¡Listo, {values.name.trim() || "atleta"}! Esto es lo que te recomiendo:
            </p>
            <GuidelinesSummary guidelines={guidelines} />
          </>
        )}

        {error && (
          <p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/10 p-2.5 text-sm text-rose-100">
            {error}
          </p>
        )}
      </div>

      <div className="flex gap-2">
        {step > 0 && (
          <button type="button" onClick={() => setStep((s) => s - 1)} disabled={pending} className="btn-secondary">
            <ChevronLeft className="size-4" /> Atrás
          </button>
        )}
        {step < last ? (
          <button type="button" onClick={next} className="btn-primary flex-1">
            Siguiente <ChevronRight className="size-4" />
          </button>
        ) : (
          <button type="button" onClick={submit} disabled={pending} className="btn-primary flex-1">
            <Sparkles className="size-4" /> {pending ? "Creando tu rutina…" : "Crear mi rutina"}
          </button>
        )}
      </div>
    </div>
  );
}

/** `group` renders a div: a <label> around several buttons would activate the first one on click. */
function Field({ label, group = false, children }: { label: string; group?: boolean; children: React.ReactNode }) {
  const Tag = group ? "div" : "label";
  return (
    <Tag className="flex flex-col gap-1.5">
      <span className="label">{label}</span>
      {children}
    </Tag>
  );
}

function Choice({
  active,
  onClick,
  compact = false,
  children,
}: {
  active: boolean;
  onClick: () => void;
  compact?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex rounded-xl border text-left transition active:scale-[0.98] ${
        compact ? "items-center justify-center px-2 py-2 text-sm font-medium" : "flex-col gap-0.5 px-3 py-2.5"
      } ${active ? "border-lime-400 bg-lime-400/10 text-zinc-50" : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-zinc-500"}`}
    >
      {children}
    </button>
  );
}
