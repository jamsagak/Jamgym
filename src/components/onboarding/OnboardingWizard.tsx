"use client";

import {
  Activity,
  ArrowLeft,
  Armchair,
  BicepsFlexed,
  Building2,
  Cable,
  Dumbbell,
  Flame,
  Footprints,
  HeartPulse,
  Leaf,
  Mars,
  Medal,
  PersonStanding,
  Rocket,
  Scale,
  Smile,
  Sparkles,
  Sprout,
  Target,
  Trophy,
  Venus,
  Weight,
  X,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { completeOnboardingAction } from "@/app/actions";
import { brand } from "@/brand";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { buildTrainingGuidelines } from "@/domain/bodyMetrics";
import { DAY_NAMES_ES } from "@/domain/dates";
import { normalizeEquipment, normalizeFocusAreas } from "@/domain/equipment";
import { describeGoalCombination, normalizeGoals, resolvePrimaryGoal } from "@/domain/goals";
import { weightGoalTimeline } from "@/domain/plan";
import { spreadTrainingDays } from "@/domain/routineBuilder";
import {
  ACTIVITY_DESCRIPTIONS,
  ACTIVITY_LABELS,
  ACTIVITY_LEVELS,
  EQUIPMENT_ITEM_LABELS,
  EQUIPMENT_ITEMS,
  EXPERIENCE_LABELS,
  EXPERIENCE_LEVELS,
  FOCUS_AREA_LABELS,
  FOCUS_AREAS,
  MOTIVATION_LABELS,
  MOTIVATIONS,
  SESSION_LENGTHS,
  SEX_LABELS,
  SEXES,
  WEEKDAY_SHORT_ES,
  type ActivityLevel,
  type EquipmentItem,
  type Experience,
  type FocusArea,
  type Goal,
  type Motivation,
  type Sex,
} from "@/domain/types";
import type { OnboardingInput } from "@/server/schemas";
import { BodyIcon } from "./BodyIcon";
import { CreatingPlan } from "./CreatingPlan";
import { PlanSummary } from "./PlanSummary";
import { Chip, OptionCard, OptionGroup } from "./ui";
import { WeightRecommendationCard } from "./WeightRecommendation";
import { WheelPicker } from "./WheelPicker";

export interface WizardValues {
  /** Every chosen goal (at least one to continue); the primary one is derived. */
  goals: Goal[];
  motivations: Motivation[];
  focusAreas: FocusArea[];
  experience: Experience | "";
  activityLevel: ActivityLevel | "";
  sex: Sex | "";
  age: number;
  heightCm: number;
  heightUnit: "cm" | "ft";
  weightKg: number;
  weightUnit: "kg" | "lbs";
  /** Null = same as the current weight. */
  targetWeightKg: number | null;
  bodyFatPct: string;
  equipment: EquipmentItem[];
  daysPerWeek: number;
  trainingDays: number[];
  sessionMinutes: number;
  injuries: string;
}

const STEPS = [
  "goal",
  "motivation",
  "focus",
  "experience",
  "activity",
  "sex",
  "age",
  "height",
  "weight",
  "target",
  "equipment",
  "frequency",
  "days",
  "injuries",
  "summary",
] as const;
type StepId = (typeof STEPS)[number];
const LAST = STEPS.length - 1;

const COPY: Record<StepId, { title: string; subtitle?: string }> = {
  goal: { title: "¿Qué quieres conseguir?", subtitle: "Puedes elegir varios." },
  motivation: { title: "¿Qué te motiva?", subtitle: "Elige todas las que quieras. Tu coach lo tendrá en cuenta al hablarte." },
  focus: { title: "¿En qué áreas quieres enfocarte?", subtitle: "Les daremos algo más de volumen en tu rutina." },
  experience: { title: "¿Cuál es tu nivel de experiencia?" },
  activity: { title: "¿Cómo es tu día a día?", subtitle: "Sin contar el entrenamiento." },
  sex: { title: "¿Cuál es tu sexo?", subtitle: "Solo se usa en las fórmulas de gasto energético." },
  age: { title: "¿Cuántos años tienes?" },
  height: { title: "¿Cuánto mides?" },
  weight: { title: "¿Cuánto pesas ahora?" },
  target: { title: "¿Cuál es tu peso objetivo?", subtitle: "Si quieres mantenerte, déjalo igual que tu peso actual." },
  equipment: { title: "¿Qué material tienes?", subtitle: "Elige todo lo que tengas a mano." },
  frequency: { title: "¿Cuántas veces por semana quieres entrenar?" },
  days: { title: "¿Qué días entrenarás?" },
  injuries: { title: "¿Tienes alguna lesión o limitación?", subtitle: "Opcional. Así evitamos los ejercicios que te molesten." },
  summary: { title: "Tu plan", subtitle: "Calculado a partir de tus respuestas." },
};

const GOAL_OPTIONS: { value: Goal; title: string; description: string; icon: React.ReactNode }[] = [
  { value: "hypertrophy", title: "Ganar músculo", description: "Más volumen muscular.", icon: <BicepsFlexed /> },
  { value: "strength", title: "Ganar fuerza", description: "Levantar más peso en los ejercicios básicos.", icon: <Trophy /> },
  { value: "fat_loss", title: "Perder grasa", description: "Bajar grasa conservando el músculo.", icon: <Flame /> },
  { value: "recomposition", title: "Verse mejor", description: "Perder grasa y ganar músculo a la vez.", icon: <Sparkles /> },
  { value: "general", title: "Mantenerse en forma", description: "Salud, energía y constancia.", icon: <HeartPulse /> },
];

const MOTIVATION_ICONS: Record<Motivation, React.ReactNode> = {
  health: <HeartPulse />,
  weight_loss: <Scale />,
  appearance: <Sparkles />,
  stress_relief: <Leaf />,
  energy: <Zap />,
  enjoyment: <Smile />,
};

const EXPERIENCE_HINTS: Record<Experience, string> = {
  beginner: "Nunca he entrenado o llevo menos de 6 meses.",
  intermediate: "Entreno con constancia desde hace 6 meses a 2 años.",
  advanced: "Más de 2 años entrenando en serio.",
};
const EXPERIENCE_ICONS: Record<Experience, React.ReactNode> = { beginner: <Sprout />, intermediate: <Medal />, advanced: <Rocket /> };

const ACTIVITY_ICONS: Record<ActivityLevel, React.ReactNode> = {
  sedentary: <Armchair />,
  light: <Footprints />,
  moderate: <PersonStanding />,
  active: <Activity />,
  very_active: <Zap />,
};

const EQUIPMENT_ICONS: Record<EquipmentItem, React.ReactNode> = {
  bodyweight: <PersonStanding />,
  dumbbells: <Dumbbell />,
  barbell: <Target />,
  kettlebells: <Weight />,
  machines: <Cable />,
  full_gym: <Building2 />,
};
const EQUIPMENT_HINTS: Partial<Record<EquipmentItem, string>> = {
  full_gym: "Incluye todo lo anterior.",
  machines: "Incluye poleas y máquinas de cardio.",
};

const CREATE_STEPS = (coachEnabled: boolean) => [
  "Guardando tu perfil",
  "Calculando tus guías",
  "Creando tu rutina",
  coachEnabled ? "Preparando a tu coach" : "Preparando tu plan de hoy",
];

const DRAFT_KEY = "jamgym.onboarding.v2";
const LB = 0.45359237;
const round1 = (n: number) => Math.round(n * 10) / 10;
const range = (from: number, to: number, step = 1) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => round1(from + i * step));

const AGES = range(14, 90);
const HEIGHTS_CM = range(100, 250);
const HEIGHTS_IN = range(40, 98);
const WEIGHTS_KG = range(30, 300, 0.5);
const WEIGHTS_LB = range(66, 660);

const formatKg = (v: number) => String(v).replace(".", ",");
const formatInches = (inches: number) => `${Math.floor(inches / 12)}′ ${inches % 12}″`;

function parseBodyFat(raw: string): number | null | "invalid" {
  const t = raw.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 3 && n <= 70 ? n : "invalid";
}

function isStepValid(step: StepId, v: WizardValues): boolean {
  switch (step) {
    case "goal":
      return v.goals.length > 0;
    case "motivation":
      return v.motivations.length > 0;
    case "focus":
      return v.focusAreas.length > 0;
    case "experience":
      return v.experience !== "";
    case "activity":
      return v.activityLevel !== "";
    case "sex":
      return v.sex !== "";
    case "target":
      return parseBodyFat(v.bodyFatPct) !== "invalid";
    case "equipment":
      return v.equipment.length > 0;
    case "days":
      return v.trainingDays.length === v.daysPerWeek;
    default:
      return true;
  }
}

function toInput(v: WizardValues, currentYear: number): OnboardingInput {
  const bodyFat = parseBodyFat(v.bodyFatPct);
  return {
    birthYear: currentYear - v.age,
    sex: v.sex as Sex,
    heightCm: v.heightCm,
    bodyweightKg: v.weightKg,
    bodyFatPct: bodyFat === "invalid" ? null : bodyFat,
    targetWeightKg: v.targetWeightKg ?? v.weightKg,
    activityLevel: v.activityLevel as ActivityLevel,
    goals: normalizeGoals(v.goals),
    experience: v.experience as Experience,
    motivations: v.motivations,
    focusAreas: normalizeFocusAreas(v.focusAreas),
    trainingDays: v.trainingDays,
    sessionMinutes: v.sessionMinutes,
    equipment: normalizeEquipment(v.equipment),
    injuries: v.injuries,
  };
}

const toggle = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/** Drafts saved before multi-goal stored a single `goal`: it becomes `goals: [goal]`. */
function migrateDraft({ goal, goals, ...rest }: Partial<WizardValues> & { goal?: unknown }): Partial<WizardValues> {
  const list = normalizeGoals(Array.isArray(goals) ? goals : [goal]);
  return Array.isArray(goals) || list.length ? { ...rest, goals: list } : rest;
}

export function OnboardingWizard({
  initial,
  currentYear,
  today,
  coachEnabled,
  repeat,
}: {
  initial: WizardValues;
  currentYear: number;
  today: string;
  coachEnabled: boolean;
  repeat: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState<WizardValues>(initial);
  const [step, setStep] = useState(0);
  const [restored, setRestored] = useState(false);
  const [phase, setPhase] = useState<"questions" | "creating">("questions");
  const [done, setDone] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const navigated = useRef(false);
  /** The suggested target is preselected once, the first time the target step is shown. */
  const targetPrefilled = useRef(false);
  const ticker = useRef<ReturnType<typeof setInterval> | null>(null);
  const createSteps = CREATE_STEPS(coachEnabled);
  const id = STEPS[step]!;

  // Restore an in-progress draft (a refresh must not lose answers).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      const draft = raw ? (JSON.parse(raw) as { values?: Partial<WizardValues> & { goal?: unknown }; step?: number }) : null;
      if (draft?.values) {
        const restoredValues = migrateDraft(draft.values);
        setValues((v) => ({ ...v, ...restoredValues }));
      }
      if (typeof draft?.step === "number") setStep(Math.min(LAST, Math.max(0, draft.step)));
    } catch {
      // Ignore a corrupt draft.
    }
    setRestored(true);
  }, []);

  useEffect(() => {
    // Untouched answers are just the saved profile: no draft needed (and none to go stale).
    if (!restored || (values === initial && step === 0)) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ values, step }));
    } catch {
      // Storage full or disabled: the wizard still works, just without persistence.
    }
  }, [values, step, restored, initial]);

  // Move focus to the new question (screen readers) and back to the top.
  useEffect(() => {
    if (!navigated.current) return;
    scrollRef.current?.scrollTo({ top: 0 });
    headingRef.current?.focus();
  }, [step, phase]);

  useEffect(() => () => {
    if (ticker.current) clearInterval(ticker.current);
  }, []);

  const set = <K extends keyof WizardValues>(key: K, value: WizardValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const go = (to: number) => {
    navigated.current = true;
    setStep(Math.min(LAST, Math.max(0, to)));
  };

  const valid = isStepValid(id, values);

  const guidelines = useMemo(
    () =>
      id === "summary" || id === "target"
        ? buildTrainingGuidelines(
            {
              birthYear: currentYear - values.age,
              sex: values.sex || null,
              heightCm: values.heightCm,
              weightKg: values.weightKg,
              bodyFatPct: (() => {
                const bf = parseBodyFat(values.bodyFatPct);
                return bf === "invalid" ? null : bf;
              })(),
              activityLevel: values.activityLevel || null,
              goal: resolvePrimaryGoal(values.goals),
              goals: values.goals,
              experience: values.experience || "beginner",
              daysPerWeek: values.trainingDays.length || values.daysPerWeek,
              sessionMinutes: values.sessionMinutes,
              injuries: values.injuries,
              targetWeightKg: values.targetWeightKg ?? values.weightKg,
              startDate: today,
            },
            currentYear,
          )
        : null,
    [id, values, currentYear, today],
  );

  // First visit to the target step with an untouched target (= current weight): preselect the suggestion.
  const suggestedTargetKg = guidelines?.weightRecommendation.suggestedTargetKg ?? null;
  useEffect(() => {
    if (!restored || id !== "target" || targetPrefilled.current) return;
    targetPrefilled.current = true;
    const untouched = values.targetWeightKg === null || values.targetWeightKg === values.weightKg;
    if (untouched && suggestedTargetKg !== null && Math.abs(suggestedTargetKg - values.weightKg) >= 1) {
      setValues((v) => ({ ...v, targetWeightKg: suggestedTargetKg }));
    }
  }, [restored, id, suggestedTargetKg, values.targetWeightKg, values.weightKg]);

  function submit() {
    navigated.current = true;
    setPhase("creating");
    setSubmitError(null);
    setDone(0);
    if (ticker.current) clearInterval(ticker.current);
    // Labels advance on the client; the last one waits for the server action.
    ticker.current = setInterval(() => setDone((d) => Math.min(d + 1, createSteps.length - 1)), 900);
    void (async () => {
      let result: Awaited<ReturnType<typeof completeOnboardingAction>>;
      try {
        result = await completeOnboardingAction(toInput(values, currentYear));
      } catch {
        result = { ok: false, error: "Revisa tu conexión e inténtalo de nuevo." };
      }
      if (ticker.current) clearInterval(ticker.current);
      if (result.ok) {
        setDone(createSteps.length);
        try {
          sessionStorage.removeItem(DRAFT_KEY);
        } catch {
          // ignore
        }
        const next = result.data.next;
        setTimeout(() => router.push(next), 400);
      } else {
        setDone(0);
        setSubmitError(result.error);
      }
    })();
  }

  function onContinue(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    if (id === "summary") submit();
    else go(step + 1);
  }

  const setFrequency = (n: number) =>
    setValues((v) => ({ ...v, daysPerWeek: n, trainingDays: v.trainingDays.length === n ? v.trainingDays : spreadTrainingDays(n) }));

  const toggleFocus = (area: FocusArea) =>
    setValues((v) => {
      if (area === "full_body") return { ...v, focusAreas: v.focusAreas.includes("full_body") ? [] : ["full_body"] };
      return { ...v, focusAreas: toggle(v.focusAreas.filter((a) => a !== "full_body"), area) };
    });

  const toggleEquipment = (item: EquipmentItem) =>
    setValues((v) => {
      if (item === "full_gym") return { ...v, equipment: v.equipment.includes("full_gym") ? [] : [...EQUIPMENT_ITEMS] };
      // Unselecting anything means it is not a full gym any more.
      const next = toggle<EquipmentItem>(v.equipment.filter((i) => i !== "full_gym"), item);
      return { ...v, equipment: EQUIPMENT_ITEMS.filter((i) => next.includes(i)) };
    });

  const creating = phase === "creating";
  const copy = creating
    ? { title: "Creando tu plan", subtitle: "Un momento: estamos preparando todo con tus respuestas." }
    : COPY[id];

  return (
    <div className="onb-shell fixed inset-0 z-50 flex flex-col text-white">
      <header className="mx-auto w-full max-w-xl px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex h-12 items-center gap-3">
          {!creating && step > 0 ? (
            <button
              type="button"
              onClick={() => go(step - 1)}
              aria-label="Atrás"
              className="-ml-2 flex size-11 items-center justify-center rounded-full text-ink transition hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:outline-none"
            >
              <ArrowLeft className="size-6" />
            </button>
          ) : !creating && repeat ? (
            <Link
              href="/perfil"
              aria-label="Salir del cuestionario"
              className="-ml-2 flex size-11 items-center justify-center rounded-full text-ink transition hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:outline-none"
            >
              <X className="size-6" />
            </Link>
          ) : (
            <span className="size-11 -ml-2" aria-hidden />
          )}
          <div
            role="progressbar"
            aria-label="Progreso del cuestionario"
            aria-valuemin={1}
            aria-valuemax={STEPS.length}
            aria-valuenow={creating ? STEPS.length : step + 1}
            aria-valuetext={creating ? "Creando tu plan" : `Paso ${step + 1} de ${STEPS.length}`}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised"
          >
            <div
              className="h-full rounded-full bg-brand transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${((creating ? STEPS.length : step + 1) / STEPS.length) * 100}%` }}
            />
          </div>
          <span className="w-11 text-right text-xs font-medium text-muted num" aria-hidden>
            {creating ? "" : `${step + 1}/${STEPS.length}`}
          </span>
        </div>
      </header>

      <form onSubmit={onContinue} className="flex min-h-0 flex-1 flex-col" noValidate>
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          <div key={creating ? "creating" : id} className="onb-step mx-auto w-full max-w-xl px-5 pt-4 pb-36">
            {!creating && step === 0 && (
              <div className="mb-8 flex flex-col items-center pt-2">
                <BrandLogo width={168} tagline />
                <p className="mt-3 text-center text-sm text-muted">Te damos la bienvenida a la app de {brand.name}. Responde unas preguntas y tendrás tu plan.</p>
              </div>
            )}
            <h1 ref={headingRef} tabIndex={-1} className="text-[1.7rem] leading-tight font-bold tracking-tight outline-none">
              {copy.title}
            </h1>
            {copy.subtitle && <p className="mt-2 text-base text-muted">{copy.subtitle}</p>}
            <div className="mt-6">
              {creating ? (
                <CreatingPlan
                  steps={createSteps}
                  done={done}
                  error={submitError}
                  onRetry={submit}
                  onBack={() => {
                    setPhase("questions");
                    setSubmitError(null);
                  }}
                />
              ) : (
                <StepBody
                  id={id}
                  values={values}
                  set={set}
                  setFrequency={setFrequency}
                  toggleFocus={toggleFocus}
                  toggleEquipment={toggleEquipment}
                  guidelines={guidelines}
                  goToFrequency={() => go(STEPS.indexOf("frequency"))}
                />
              )}
            </div>
          </div>
        </div>

        {!creating && (
          <div className="pointer-events-none fixed inset-x-0 bottom-0 bg-gradient-to-t from-canvas via-canvas/95 to-transparent pt-8">
            <div className="pointer-events-auto mx-auto w-full max-w-xl px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <button
                type="submit"
                disabled={!valid}
                className="h-14 w-full rounded-full bg-brand text-lg font-semibold text-on-brand shadow-lg shadow-black/30 transition active:scale-[0.98] focus-visible:ring-4 focus-visible:ring-accent/60 focus-visible:outline-none disabled:bg-raised disabled:text-dim disabled:shadow-none disabled:active:scale-100"
              >
                {id === "summary" ? "Crear mi plan" : "Continuar"}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}

function StepBody({
  id,
  values: v,
  set,
  setFrequency,
  toggleFocus,
  toggleEquipment,
  guidelines,
  goToFrequency,
}: {
  id: StepId;
  values: WizardValues;
  set: <K extends keyof WizardValues>(key: K, value: WizardValues[K]) => void;
  setFrequency: (n: number) => void;
  toggleFocus: (area: FocusArea) => void;
  toggleEquipment: (item: EquipmentItem) => void;
  guidelines: ReturnType<typeof buildTrainingGuidelines> | null;
  goToFrequency: () => void;
}) {
  const iconBox = (icon: React.ReactNode) => (
    <span className="flex size-11 items-center justify-center rounded-xl bg-surface text-accent [&>svg]:size-6" aria-hidden>
      {icon}
    </span>
  );

  switch (id) {
    case "goal": {
      const combination = describeGoalCombination(v.goals);
      return (
        <>
          <OptionGroup label="Objetivos" single={false}>
            {GOAL_OPTIONS.map((o) => (
              <OptionCard
                key={o.value}
                type="checkbox"
                name="goals"
                checked={v.goals.includes(o.value)}
                onChange={() => set("goals", normalizeGoals(toggle(v.goals, o.value)))}
                title={o.title}
                description={o.description}
                icon={iconBox(o.icon)}
              />
            ))}
          </OptionGroup>
          <p className="mt-3 min-h-10 text-sm text-accent-soft" aria-live="polite">
            {combination}
          </p>
        </>
      );
    }

    case "motivation":
      return (
        <OptionGroup label="Motivaciones" single={false}>
          {MOTIVATIONS.map((m) => (
            <OptionCard
              key={m}
              type="checkbox"
              name="motivations"
              checked={v.motivations.includes(m)}
              onChange={() => set("motivations", toggle(v.motivations, m))}
              title={MOTIVATION_LABELS[m]}
              icon={iconBox(MOTIVATION_ICONS[m])}
            />
          ))}
        </OptionGroup>
      );

    case "focus":
      return (
        <>
          <OptionGroup label="Áreas de enfoque" single={false} className="grid grid-cols-2 gap-3">
            {FOCUS_AREAS.map((a) => (
              <FocusCard key={a} area={a} checked={v.focusAreas.includes(a)} onChange={() => toggleFocus(a)} />
            ))}
          </OptionGroup>
          <p className="mt-3 text-sm text-muted">«Cuerpo completo» reparte el trabajo por igual y sustituye a las demás.</p>
        </>
      );

    case "experience":
      return (
        <OptionGroup label="Nivel de experiencia" single>
          {EXPERIENCE_LEVELS.map((x) => (
            <OptionCard
              key={x}
              type="radio"
              name="experience"
              checked={v.experience === x}
              onChange={() => set("experience", x)}
              title={EXPERIENCE_LABELS[x]}
              description={EXPERIENCE_HINTS[x]}
              icon={iconBox(EXPERIENCE_ICONS[x])}
            />
          ))}
        </OptionGroup>
      );

    case "activity":
      return (
        <OptionGroup label="Nivel de actividad" single>
          {ACTIVITY_LEVELS.map((a) => (
            <OptionCard
              key={a}
              type="radio"
              name="activity"
              checked={v.activityLevel === a}
              onChange={() => set("activityLevel", a)}
              title={ACTIVITY_LABELS[a]}
              description={ACTIVITY_DESCRIPTIONS[a]}
              icon={iconBox(ACTIVITY_ICONS[a])}
            />
          ))}
        </OptionGroup>
      );

    case "sex":
      return (
        <OptionGroup label="Sexo" single>
          {SEXES.map((s) => (
            <OptionCard
              key={s}
              type="radio"
              name="sex"
              checked={v.sex === s}
              onChange={() => set("sex", s)}
              title={SEX_LABELS[s]}
              icon={iconBox(s === "male" ? <Mars /> : <Venus />)}
            />
          ))}
        </OptionGroup>
      );

    case "age":
      return (
        <WheelPicker values={AGES} value={v.age} onChange={(n) => set("age", n)} format={String} label="Edad" unit="años" />
      );

    case "height":
      return (
        <div className="flex flex-col gap-6">
          <UnitToggle
            name="height-unit"
            options={[
              ["cm", "cm"],
              ["ft", "ft"],
            ]}
            value={v.heightUnit}
            onChange={(u) => set("heightUnit", u as WizardValues["heightUnit"])}
          />
          {v.heightUnit === "cm" ? (
            <WheelPicker key="cm" values={HEIGHTS_CM} value={v.heightCm} onChange={(n) => set("heightCm", n)} format={String} label="Estatura" unit="cm" />
          ) : (
            <WheelPicker
              key="ft"
              values={HEIGHTS_IN}
              value={Math.round(v.heightCm / 2.54)}
              onChange={(inches) => set("heightCm", round1(inches * 2.54))}
              format={formatInches}
              label="Estatura en pies y pulgadas"
            />
          )}
        </div>
      );

    case "weight":
      return (
        <div className="flex flex-col gap-6">
          <WeightUnitToggle value={v.weightUnit} onChange={(u) => set("weightUnit", u)} />
          <WeightWheel unit={v.weightUnit} kg={v.weightKg} onChange={(kg) => set("weightKg", kg)} label="Peso actual" />
        </div>
      );

    case "target": {
      const target = v.targetWeightKg ?? v.weightKg;
      const timeline = weightGoalTimeline({ currentKg: v.weightKg, targetKg: target, heightCm: v.heightCm, startDate: null });
      const bodyFat = parseBodyFat(v.bodyFatPct);
      return (
        <div className="flex flex-col gap-6">
          <WeightUnitToggle value={v.weightUnit} onChange={(u) => set("weightUnit", u)} />
          <WeightWheel unit={v.weightUnit} kg={target} onChange={(kg) => set("targetWeightKg", kg)} label="Peso objetivo" />
          <p className="text-center text-sm text-ink-2" aria-live="polite">
            {timeline.kind === "maintain"
              ? "Objetivo: mantener tu peso actual."
              : `${timeline.deltaKg > 0 ? "+" : "−"}${formatKg(Math.abs(timeline.deltaKg))} kg respecto a tu peso actual.`}
          </p>
          {timeline.kind === "unrealistic" && (
            <p role="alert" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-warning-soft">
              {timeline.warning}
            </p>
          )}
          {guidelines && (
            <WeightRecommendationCard
              recommendation={guidelines.weightRecommendation}
              unit={v.weightUnit}
              targetKg={target}
              onUse={(kg) => set("targetWeightKg", kg)}
            />
          )}
          <label className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink">% de grasa corporal (opcional)</span>
            <input
              value={v.bodyFatPct}
              onChange={(e) => set("bodyFatPct", e.target.value)}
              inputMode="decimal"
              placeholder="Déjalo vacío si no lo sabes"
              aria-invalid={bodyFat === "invalid"}
              aria-describedby="body-fat-hint"
              className="h-12 rounded-2xl border border-line bg-surface px-4 text-base text-white outline-none placeholder:text-faint focus:border-brand-strong focus:ring-2 focus:ring-brand-strong/20"
            />
            <span id="body-fat-hint" className={`text-xs ${bodyFat === "invalid" ? "text-danger" : "text-muted"}`}>
              {bodyFat === "invalid"
                ? "Debe estar entre 3 y 70, o déjalo vacío."
                : "Solo si te lo han medido (báscula de bioimpedancia, plicómetro o DEXA). Afina las calorías, la proteína y tu peso recomendado."}
            </span>
          </label>
          {guidelines?.body.bmi !== null && guidelines?.body.bmi !== undefined && (
            <p className="text-xs text-faint">Tu IMC actual: {formatKg(guidelines.body.bmi)}.</p>
          )}
        </div>
      );
    }

    case "equipment":
      return (
        <OptionGroup label="Material disponible" single={false}>
          {EQUIPMENT_ITEMS.map((item) => (
            <OptionCard
              key={item}
              type="checkbox"
              name="equipment"
              checked={v.equipment.includes(item)}
              onChange={() => toggleEquipment(item)}
              title={EQUIPMENT_ITEM_LABELS[item]}
              description={EQUIPMENT_HINTS[item]}
              icon={iconBox(EQUIPMENT_ICONS[item])}
            />
          ))}
        </OptionGroup>
      );

    case "frequency":
      return (
        <div className="flex flex-col gap-8">
          <div className="text-center">
            <p className="text-7xl font-extrabold tracking-tight text-accent num" aria-hidden>
              {v.daysPerWeek}x
            </p>
            <p className="mt-1 text-base text-ink-2" aria-hidden>
              {v.daysPerWeek} {v.daysPerWeek === 1 ? "entrenamiento" : "entrenamientos"} a la semana
            </p>
          </div>
          <label className="flex flex-col gap-2">
            <span className="sr-only">Entrenamientos por semana</span>
            <input
              type="range"
              min={1}
              max={7}
              step={1}
              value={v.daysPerWeek}
              onChange={(e) => setFrequency(Number(e.target.value))}
              aria-valuetext={`${v.daysPerWeek} ${v.daysPerWeek === 1 ? "entrenamiento" : "entrenamientos"} a la semana`}
              className="h-2 w-full cursor-pointer accent-brand"
            />
            <span className="flex justify-between text-xs text-faint" aria-hidden>
              <span>1</span>
              <span>7</span>
            </span>
          </label>
          <div>
            <p id="session-length" className="mb-3 text-sm font-semibold text-ink">
              Duración de cada sesión
            </p>
            <div role="radiogroup" aria-labelledby="session-length" className="grid grid-cols-4 gap-2">
              {sessionOptions(v.sessionMinutes).map((m) => (
                <Chip
                  key={m}
                  type="radio"
                  name="session"
                  checked={v.sessionMinutes === m}
                  onChange={() => set("sessionMinutes", m)}
                  className="h-12"
                >
                  {m} min
                </Chip>
              ))}
            </div>
          </div>
        </div>
      );

    case "days": {
      const count = v.trainingDays.length;
      return (
        <div className="flex flex-col gap-5">
          <div role="group" aria-label="Días de entrenamiento" className="flex justify-between gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7].map((day) => (
              <Chip
                key={day}
                type="checkbox"
                name="days"
                checked={v.trainingDays.includes(day)}
                onChange={() => set("trainingDays", toggle(v.trainingDays, day).sort((a, b) => a - b))}
                label={DAY_NAMES_ES[day]}
                className="size-12 text-base"
              >
                {WEEKDAY_SHORT_ES[day]}
              </Chip>
            ))}
          </div>
          <p className={`text-sm ${count === v.daysPerWeek ? "text-ink-2" : "text-warning"}`} aria-live="polite">
            {count === v.daysPerWeek
              ? `${count} de ${v.daysPerWeek} días elegidos. Puedes cambiarlos: mejor si dejas un día de descanso entre sesiones.`
              : `Elige exactamente ${v.daysPerWeek} ${v.daysPerWeek === 1 ? "día" : "días"} (llevas ${count}).`}
          </p>
          <button type="button" onClick={goToFrequency} className="self-start text-sm font-medium text-accent underline-offset-4 hover:underline">
            Cambiar la frecuencia
          </button>
        </div>
      );
    }

    case "injuries":
      return (
        <label className="flex flex-col gap-2">
          <span className="sr-only">Lesiones o limitaciones</span>
          <textarea
            value={v.injuries}
            onChange={(e) => set("injuries", e.target.value)}
            rows={5}
            maxLength={1000}
            placeholder="Ej.: me molesta la rodilla derecha al hacer sentadilla profunda"
            className="rounded-2xl border border-line bg-surface p-4 text-base text-white outline-none placeholder:text-faint focus:border-brand-strong focus:ring-2 focus:ring-brand-strong/20"
          />
          <span className="text-xs text-muted">Si no tienes ninguna, deja el campo vacío y continúa.</span>
        </label>
      );

    case "summary":
      return guidelines && v.goals.length && v.experience && v.activityLevel ? (
        <PlanSummary
          guidelines={guidelines}
          profile={{
            goals: normalizeGoals(v.goals),
            experience: v.experience,
            activityLevel: v.activityLevel,
            focusAreas: normalizeFocusAreas(v.focusAreas),
            motivations: v.motivations,
            daysPerWeek: v.trainingDays.length,
            sessionMinutes: v.sessionMinutes,
          }}
        />
      ) : null;
  }
}

function sessionOptions(current: number): number[] {
  const options: number[] = [...SESSION_LENGTHS];
  if (!options.includes(current)) options.push(current);
  return options.sort((a, b) => a - b);
}

function FocusCard({ area, checked, onChange }: { area: FocusArea; checked: boolean; onChange: () => void }) {
  return (
    <label className="group flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-4 text-center transition-colors has-[:checked]:border-brand-strong has-[:checked]:bg-brand/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/70 hover:border-line-strong">
      <input type="checkbox" name="focus" checked={checked} onChange={onChange} className="sr-only" />
      <BodyIcon area={area} />
      <span className="text-sm font-semibold text-white">{FOCUS_AREA_LABELS[area]}</span>
    </label>
  );
}

function UnitToggle({
  name,
  options,
  value,
  onChange,
}: {
  name: string;
  options: [string, string][];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Unidad" className="mx-auto flex gap-1 rounded-full border border-line bg-surface p-1">
      {options.map(([key, label]) => (
        <label
          key={key}
          className="flex h-9 w-20 cursor-pointer items-center justify-center rounded-full text-sm font-semibold text-ink-2 transition-colors has-[:checked]:bg-brand has-[:checked]:text-on-brand has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/70"
        >
          <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} className="sr-only" />
          {label}
        </label>
      ))}
    </div>
  );
}

function WeightUnitToggle({ value, onChange }: { value: "kg" | "lbs"; onChange: (unit: "kg" | "lbs") => void }) {
  return (
    <UnitToggle
      name="weight-unit"
      options={[
        ["kg", "kg"],
        ["lbs", "lbs"],
      ]}
      value={value}
      onChange={(u) => onChange(u as "kg" | "lbs")}
    />
  );
}

function WeightWheel({ unit, kg, onChange, label }: { unit: "kg" | "lbs"; kg: number; onChange: (kg: number) => void; label: string }) {
  return unit === "kg" ? (
    <WheelPicker key="kg" values={WEIGHTS_KG} value={kg} onChange={onChange} format={formatKg} label={label} unit="kg" />
  ) : (
    <WheelPicker
      key="lbs"
      values={WEIGHTS_LB}
      value={Math.round(kg / LB)}
      onChange={(lbs) => onChange(round1(lbs * LB))}
      format={String}
      label={label}
      unit="lbs"
    />
  );
}
