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
  Info,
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
import { completeOnboardingAction, updateProfileFromQuestionnaireAction } from "@/app/actions";
import { brand } from "@/brand";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { buildTrainingGuidelines } from "@/domain/bodyMetrics";
import { DAY_NAMES_ES } from "@/domain/dates";
import { equipmentAccessFromItems, normalizeEquipment, normalizeFocusAreas } from "@/domain/equipment";
import { describeGoalCombination, normalizeGoals, resolvePrimaryGoal } from "@/domain/goals";
import { weightGoalTimeline } from "@/domain/plan";
import { buildStarterRoutineFor, routineVolume, spreadTrainingDays, type CatalogExercise } from "@/domain/routineBuilder";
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
  GOAL_TITLES,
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
import { parseTypedNumber } from "./wheelScroll";
import { WheelPicker } from "./WheelPicker";

export interface WizardValues {
  /** Every chosen goal (at least one to continue); the primary one is derived. */
  goals: Goal[];
  /** Optional. */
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
  /** The chosen weekdays; their count is the weekly frequency. */
  trainingDays: number[];
  sessionMinutes: number;
  injuries: string;
}

/**
 * Ten screens (nine for TNT members, who train at a full gym and skip the equipment one):
 * motivations ride along the goal screen (optional), injuries along experience, sex with
 * age, height with weight, and the weekly frequency is the number of chosen days.
 */
const ALL_STEPS = ["goal", "focus", "experience", "activity", "about", "measures", "target", "equipment", "schedule", "summary"] as const;
type StepId = (typeof ALL_STEPS)[number];

const COPY: Record<StepId, { title: string; subtitle?: string }> = {
  goal: { title: "¿Qué quieres conseguir?", subtitle: "Puedes elegir varios." },
  focus: { title: "¿En qué áreas quieres enfocarte?", subtitle: "Les daremos algo más de volumen en tu rutina." },
  experience: { title: "¿Cuál es tu nivel de experiencia?" },
  activity: {
    title: "¿Cuánto te mueves en una semana normal?",
    subtitle: "Cuenta tu trabajo, tus pasos y también los entrenamientos que vas a hacer con tu plan.",
  },
  about: { title: "Cuéntanos sobre ti", subtitle: "Tu sexo y tu edad solo se usan en las fórmulas de gasto energético." },
  measures: { title: "¿Cuánto mides y cuánto pesas?" },
  target: { title: "¿Cuál es tu peso objetivo?", subtitle: "Si quieres mantenerte, déjalo igual que tu peso actual." },
  equipment: { title: "¿Qué material tienes?", subtitle: "Elige todo lo que tengas a mano." },
  schedule: { title: "¿Cuándo vas a entrenar?" },
  summary: { title: "Tu plan", subtitle: "Calculado a partir de tus respuestas." },
};

const GOAL_DESCRIPTIONS: Record<Goal, string> = {
  hypertrophy: "Más volumen muscular.",
  strength: "Levantar más peso en los ejercicios básicos.",
  fat_loss: "Bajar grasa conservando el músculo.",
  recomposition: "Verte mejor: perder grasa y ganar músculo a la vez.",
  general: "Salud, energía y constancia.",
};
const GOAL_ICONS: Record<Goal, React.ReactNode> = {
  hypertrophy: <BicepsFlexed />,
  strength: <Trophy />,
  fat_loss: <Flame />,
  recomposition: <Sparkles />,
  general: <HeartPulse />,
};
const GOAL_ORDER: Goal[] = ["hypertrophy", "strength", "fat_loss", "recomposition", "general"];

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
const UPDATE_STEPS = ["Guardando tus datos", "Calculando tus guías"];

const DRAFT_KEY = "jamgym.onboarding.v3";
const OLD_DRAFT_KEYS = ["jamgym.onboarding.v2"];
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
    case "focus":
      return v.focusAreas.length > 0;
    case "experience":
      return v.experience !== "";
    case "activity":
      return v.activityLevel !== "";
    case "about":
      return v.sex !== "";
    case "target":
      return parseBodyFat(v.bodyFatPct) !== "invalid";
    case "equipment":
      return v.equipment.length > 0;
    case "schedule":
      return v.trainingDays.length > 0;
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

function clearDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function OnboardingWizard({
  initial,
  currentYear,
  today,
  coachEnabled,
  repeat,
  exitHref,
  activeRoutineName,
  skipEquipment,
  catalog,
}: {
  initial: WizardValues;
  currentYear: number;
  today: string;
  coachEnabled: boolean;
  /** Repeating the questionnaire (a profile and usually a routine already exist). */
  repeat: boolean;
  /** Where the exit (X) goes; null on the first questionnaire, which has nowhere to go back to. */
  exitHref: string | null;
  /** The routine a new plan would replace (repeat only). */
  activeRoutineName: string | null;
  /** TNT members train at a full gym: the equipment screen is skipped. */
  skipEquipment: boolean;
  /** Exercise catalog, to show the volume of the routine the server will build. */
  catalog: CatalogExercise[];
}) {
  const router = useRouter();
  const steps = useMemo<readonly StepId[]>(() => (skipEquipment ? ALL_STEPS.filter((s) => s !== "equipment") : ALL_STEPS), [skipEquipment]);
  const last = steps.length - 1;
  const [values, setValues] = useState<WizardValues>(initial);
  const [step, setStep] = useState(0);
  const [restored, setRestored] = useState(false);
  const [phase, setPhase] = useState<"questions" | "creating">("questions");
  const [mode, setMode] = useState<"routine" | "profile">("routine");
  const [done, setDone] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const navigated = useRef(false);
  /** The suggested target is preselected once, the first time the target step is shown. */
  const targetPrefilled = useRef(false);
  const ticker = useRef<ReturnType<typeof setInterval> | null>(null);
  const createSteps = mode === "profile" ? UPDATE_STEPS : CREATE_STEPS(coachEnabled);
  const id = steps[step]!;

  // Restore an in-progress draft (a refresh must not lose answers).
  useEffect(() => {
    try {
      for (const key of OLD_DRAFT_KEYS) sessionStorage.removeItem(key);
      const raw = sessionStorage.getItem(DRAFT_KEY);
      const draft = raw ? (JSON.parse(raw) as { values?: Partial<WizardValues>; step?: string }) : null;
      if (draft?.values) {
        const restoredValues = draft.values;
        setValues((v) => ({ ...v, ...restoredValues }));
      }
      const index = steps.indexOf(draft?.step as StepId);
      if (index > 0) setStep(index);
    } catch {
      // Ignore a corrupt draft.
    }
    setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Untouched answers are just the saved profile: no draft needed (and none to go stale).
    if (!restored || (values === initial && step === 0)) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ values, step: steps[step] }));
    } catch {
      // Storage full or disabled: the wizard still works, just without persistence.
    }
  }, [values, step, restored, initial, steps]);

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
    setStep(Math.min(last, Math.max(0, to)));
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
              daysPerWeek: values.trainingDays.length || 3,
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

  // The routine the server will create from these answers (same pure builder), for the summary's numbers.
  const volume = useMemo(() => {
    if (id !== "summary" || !guidelines || !catalog.length) return null;
    const equipment = normalizeEquipment(values.equipment);
    const routine = buildStarterRoutineFor(
      {
        trainingDays: values.trainingDays,
        daysPerWeek: values.trainingDays.length,
        equipmentAccess: equipmentAccessFromItems(equipment),
        equipment,
        focusAreas: normalizeFocusAreas(values.focusAreas),
        injuries: values.injuries.trim() || null,
        sessionMinutes: values.sessionMinutes,
      },
      guidelines,
      catalog,
    );
    return routine.days.length ? routineVolume(routine, catalog) : null;
  }, [id, guidelines, catalog, values.equipment, values.trainingDays, values.focusAreas, values.injuries, values.sessionMinutes]);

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

  function submit(as: "routine" | "profile" = mode) {
    const labels = as === "profile" ? UPDATE_STEPS : CREATE_STEPS(coachEnabled);
    navigated.current = true;
    setMode(as);
    setPhase("creating");
    setSubmitError(null);
    setDone(0);
    if (ticker.current) clearInterval(ticker.current);
    // Labels advance on the client; the last one waits for the server action.
    ticker.current = setInterval(() => setDone((d) => Math.min(d + 1, labels.length - 1)), 900);
    void (async () => {
      const action = as === "profile" ? updateProfileFromQuestionnaireAction : completeOnboardingAction;
      let result: Awaited<ReturnType<typeof completeOnboardingAction>>;
      try {
        result = await action(toInput(values, currentYear));
      } catch {
        result = { ok: false, error: "Revisa tu conexión e inténtalo de nuevo." };
      }
      if (ticker.current) clearInterval(ticker.current);
      if (result.ok) {
        setDone(labels.length);
        clearDraft();
        const next = as === "profile" ? (exitHref ?? result.data.next) : result.data.next;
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
    if (id === "summary") submit("routine");
    else go(step + 1);
  }

  /** Picks a weekly frequency: a well-spread set of that many days (unless the chosen days already match). */
  const setFrequency = (n: number) =>
    setValues((v) => ({ ...v, trainingDays: v.trainingDays.length === n ? v.trainingDays : spreadTrainingDays(n) }));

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
    ? mode === "profile"
      ? { title: "Actualizando tus datos", subtitle: "Un momento: tu rutina actual no cambia." }
      : { title: "Creando tu plan", subtitle: "Un momento: estamos preparando todo con tus respuestas." }
    : COPY[id];
  const isSummary = id === "summary";
  const offerUpdateOnly = repeat && isSummary;
  const current = creating ? steps.length : step + 1;

  return (
    <div className="onb-shell fixed inset-0 z-50 flex flex-col text-ink">
      <header className="mx-auto w-full max-w-xl px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex h-12 items-center gap-3">
          {!creating && step > 0 ? (
            <button type="button" onClick={() => go(step - 1)} aria-label="Atrás" className="btn-icon -ml-1">
              <ArrowLeft className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : (
            <span className="-ml-1 size-11 shrink-0" aria-hidden />
          )}
          <div
            role="progressbar"
            aria-label="Progreso del cuestionario"
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={current}
            aria-valuetext={creating ? "Guardando tus respuestas" : `Paso ${current} de ${steps.length}`}
            className="flex flex-1 gap-1"
          >
            {steps.map((s, i) => (
              <span
                key={s}
                className="h-1 flex-1 rounded-full bg-track motion-safe:transition-colors motion-safe:duration-(--dur-slow)"
                style={i < current ? { backgroundImage: "var(--gradient-progress)" } : undefined}
              />
            ))}
          </div>
          <span className="t-meta num shrink-0 text-right whitespace-nowrap" aria-hidden>
            {creating ? "" : `Paso ${current} de ${steps.length}`}
          </span>
          {exitHref && !creating ? (
            <Link href={exitHref} onClick={clearDraft} aria-label="Salir sin guardar cambios" className="btn-icon -mr-1">
              <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          ) : exitHref ? (
            <span className="-mr-1 size-11 shrink-0" aria-hidden />
          ) : null}
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
      <form onSubmit={onContinue} className="flex min-h-0 flex-1 flex-col" noValidate>
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          <div
            key={creating ? "creating" : id}
            className={`onb-step mx-auto w-full max-w-xl px-5 pt-4 ${
              offerUpdateOnly ? "pb-[calc(15rem+env(safe-area-inset-bottom))]" : "pb-[calc(8rem+env(safe-area-inset-bottom))]"
            }`}
          >
            {!creating && step === 0 && !repeat && (
              <div className="mb-8 flex flex-col items-center pt-2">
                <BrandLogo width={168} tagline />
                <p className="t-meta mt-4 max-w-[34ch] text-center">Te damos la bienvenida a la app de {brand.name}. Responde unas preguntas y tendrás tu plan.</p>
              </div>
            )}
            {!creating && step === 0 && repeat && (
              <p className="t-meta mb-6 flex gap-2 rounded-control border border-hairline bg-surface p-3 text-ink-2">
                <Info className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                <span>
                  Al final eliges: crear una rutina nueva, que reemplaza {activeRoutineName ? `«${activeRoutineName}»` : "tu rutina activa"}, o solo
                  actualizar tus datos sin tocar tu rutina. Si sales con la X, no se guarda nada.
                </span>
              </p>
            )}
            <h1 ref={headingRef} tabIndex={-1} className="t-display outline-none">
              {copy.title}
            </h1>
            {copy.subtitle && <p className="t-body mt-2 text-muted">{copy.subtitle}</p>}
            <div className="mt-6">
              {creating ? (
                <CreatingPlan
                  steps={createSteps}
                  done={done}
                  error={submitError}
                  onRetry={() => submit()}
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
                  volume={volume}
                />
              )}
            </div>
          </div>
        </div>

        {!creating && (
          <div
            className="pointer-events-none fixed inset-x-0 bottom-0 pt-10"
            style={{ background: "linear-gradient(to top, var(--brand-canvas) 70%, transparent)" }}
          >
            <div className="pointer-events-auto mx-auto flex w-full max-w-xl flex-col gap-2 px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {offerUpdateOnly && activeRoutineName && (
                <p className="t-meta text-center text-ink-2">
                  «Crear mi nueva rutina» reemplaza «{activeRoutineName}». Tu rutina actual queda en Rutinas guardadas y tu historial se
                  conserva.
                </p>
              )}
              <button type="submit" disabled={!valid} className="btn-primary btn-lg w-full text-lg">
                {isSummary ? (repeat ? "Crear mi nueva rutina" : "Crear mi plan") : "Continuar"}
              </button>
              {offerUpdateOnly && (
                <button type="button" onClick={() => submit("profile")} className="btn-secondary h-12 w-full">
                  Solo actualizar mis datos
                </button>
              )}
            </div>
          </div>
        )}
      </form>
      </main>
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
  volume,
}: {
  id: StepId;
  values: WizardValues;
  set: <K extends keyof WizardValues>(key: K, value: WizardValues[K]) => void;
  setFrequency: (n: number) => void;
  toggleFocus: (area: FocusArea) => void;
  toggleEquipment: (item: EquipmentItem) => void;
  guidelines: ReturnType<typeof buildTrainingGuidelines> | null;
  volume: ReturnType<typeof routineVolume> | null;
}) {
  const iconBox = (icon: React.ReactNode) => (
    <span className="contents [&>svg]:size-5 [&>svg]:stroke-[1.75]" aria-hidden>
      {icon}
    </span>
  );

  switch (id) {
    case "goal": {
      const combination = describeGoalCombination(v.goals);
      return (
        <>
          <OptionGroup label="Objetivos" single={false}>
            {GOAL_ORDER.map((goal) => (
              <OptionCard
                key={goal}
                type="checkbox"
                name="goals"
                checked={v.goals.includes(goal)}
                onChange={() => set("goals", normalizeGoals(toggle(v.goals, goal)))}
                title={GOAL_TITLES[goal]}
                description={GOAL_DESCRIPTIONS[goal]}
                icon={iconBox(GOAL_ICONS[goal])}
              />
            ))}
          </OptionGroup>
          <p className="t-meta mt-3 min-h-10 text-ink-2" aria-live="polite">
            {combination}
          </p>
          <section className="mt-4" aria-labelledby="motivation-label">
            <h2 id="motivation-label" className="label mb-3">
              ¿Qué te motiva? <span className="font-normal text-muted">(opcional)</span>
            </h2>
            <div role="group" aria-labelledby="motivation-label" className="flex flex-wrap gap-2">
              {MOTIVATIONS.map((m) => (
                <Chip
                  key={m}
                  type="checkbox"
                  name="motivations"
                  checked={v.motivations.includes(m)}
                  onChange={() => set("motivations", toggle(v.motivations, m))}
                  className="h-11 gap-2 px-4 text-sm"
                >
                  <span className="inline-flex items-center gap-2 [&>svg]:size-4 [&>svg]:stroke-[1.75]">
                    {MOTIVATION_ICONS[m]}
                    {MOTIVATION_LABELS[m]}
                  </span>
                </Chip>
              ))}
            </div>
          </section>
        </>
      );
    }

    case "focus":
      return (
        <>
          <OptionGroup label="Áreas de enfoque" single={false} className="grid grid-cols-2 gap-3">
            {FOCUS_AREAS.map((a) => (
              <FocusCard key={a} area={a} checked={v.focusAreas.includes(a)} onChange={() => toggleFocus(a)} />
            ))}
          </OptionGroup>
          <p className="t-meta mt-3">«Cuerpo completo» reparte el trabajo por igual y sustituye a las demás.</p>
        </>
      );

    case "experience":
      return (
        <div className="flex flex-col gap-8">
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
          <label className="flex flex-col gap-2">
            <span className="label">
              ¿Tienes alguna lesión o limitación? <span className="font-normal text-muted">(opcional)</span>
            </span>
            <textarea
              value={v.injuries}
              onChange={(e) => set("injuries", e.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="Ej.: me molesta la rodilla derecha al hacer sentadilla profunda"
              aria-describedby="injuries-hint"
              className="input bg-surface p-4"
            />
            <span id="injuries-hint" className="t-meta">
              Si nombras la zona (rodilla, hombro, espalda baja, muñeca, codo o tobillo), dejamos fuera los ejercicios que más la cargan.
              Avísale también a tu entrenador en recepción. Si no tienes ninguna, déjalo vacío.
            </span>
          </label>
        </div>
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

    case "about":
      return (
        <div className="flex flex-col gap-8">
          <OptionGroup label="Sexo" single className="grid grid-cols-2 gap-3">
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
          <section className="flex flex-col gap-3">
            <h2 className="label text-center">Edad</h2>
            <WheelPicker values={AGES} value={v.age} onChange={(n) => set("age", n)} format={String} label="Edad" unit="años" parse={parseTypedNumber} />
            {v.age < 18 && (
              <p className="t-meta text-center">Tienes menos de 18 años: tu plan de comidas será de mantenimiento, sin dietas para bajar de peso.</p>
            )}
          </section>
        </div>
      );

    case "measures":
      return (
        <div className="flex flex-col gap-8">
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="label">Estatura</h2>
              <UnitToggle
                name="height-unit"
                label="Unidad de estatura"
                options={[
                  ["cm", "cm"],
                  ["ft", "ft"],
                ]}
                value={v.heightUnit}
                onChange={(u) => set("heightUnit", u as WizardValues["heightUnit"])}
              />
            </div>
            {v.heightUnit === "cm" ? (
              <WheelPicker
                key="cm"
                values={HEIGHTS_CM}
                value={v.heightCm}
                onChange={(n) => set("heightCm", n)}
                format={String}
                label="Estatura"
                unit="cm"
                parse={parseTypedNumber}
                visible={3}
              />
            ) : (
              <WheelPicker
                key="ft"
                values={HEIGHTS_IN}
                value={Math.round(v.heightCm / 2.54)}
                onChange={(inches) => set("heightCm", round1(inches * 2.54))}
                format={formatInches}
                label="Estatura en pies y pulgadas"
                visible={3}
              />
            )}
          </section>
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="label">Peso actual</h2>
              <WeightUnitToggle value={v.weightUnit} onChange={(u) => set("weightUnit", u)} />
            </div>
            <WeightWheel unit={v.weightUnit} kg={v.weightKg} onChange={(kg) => set("weightKg", kg)} label="Peso actual" visible={3} />
          </section>
        </div>
      );

    case "target": {
      const target = v.targetWeightKg ?? v.weightKg;
      const timeline = weightGoalTimeline({ currentKg: v.weightKg, targetKg: target, heightCm: v.heightCm, startDate: null });
      const bodyFat = parseBodyFat(v.bodyFatPct);
      const minor = v.age < 18;
      return (
        <div className="flex flex-col gap-6">
          <div className="flex justify-center">
            <WeightUnitToggle value={v.weightUnit} onChange={(u) => set("weightUnit", u)} />
          </div>
          <WeightWheel unit={v.weightUnit} kg={target} onChange={(kg) => set("targetWeightKg", kg)} label="Peso objetivo" />
          <p className="t-body text-center" aria-live="polite">
            {timeline.kind === "maintain"
              ? "Objetivo: mantener tu peso actual."
              : `${timeline.deltaKg > 0 ? "+" : "−"}${formatKg(Math.abs(timeline.deltaKg))} kg respecto a tu peso actual.`}
          </p>
          {minor ? (
            <p className="t-meta rounded-control border border-hairline bg-surface p-3 text-ink-2">
              Como tienes menos de 18 años, tu plan será de mantenimiento: lo guardamos como referencia, sin calorías para bajar o subir de
              peso. Si quieres cambiarlo, consúltalo con tu médico.
            </p>
          ) : (
            timeline.kind === "unrealistic" && (
              <p role="alert" className="t-meta rounded-control border border-warning/30 bg-warning/10 p-3 text-warning-soft">
                {timeline.warning}
              </p>
            )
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
            <span className="label">% de grasa corporal (opcional)</span>
            <input
              value={v.bodyFatPct}
              onChange={(e) => set("bodyFatPct", e.target.value)}
              inputMode="decimal"
              placeholder="Déjalo vacío si no lo sabes"
              aria-invalid={bodyFat === "invalid"}
              aria-describedby="body-fat-hint"
              className="input bg-surface"
            />
            <span id="body-fat-hint" className={`t-meta ${bodyFat === "invalid" ? "text-danger" : ""}`}>
              {bodyFat === "invalid"
                ? "Debe estar entre 3 y 70, o déjalo vacío."
                : "Solo si te lo han medido (báscula de bioimpedancia, plicómetro o DEXA). Afina las calorías, la proteína y tu peso recomendado."}
            </span>
          </label>
          {guidelines?.body.bmi !== null && guidelines?.body.bmi !== undefined && (
            <p className="t-meta">
              Tu IMC actual: <span className="num">{formatKg(guidelines.body.bmi)}</span>.
            </p>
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

    case "schedule": {
      const count = v.trainingDays.length;
      const dayNames = v.trainingDays.map((d) => DAY_NAMES_ES[d]?.toLowerCase()).join(", ");
      return (
        <div className="flex flex-col gap-8">
          <section>
            <h2 id="frequency-label" className="label mb-3">
              Días por semana
            </h2>
            <div role="radiogroup" aria-labelledby="frequency-label" className="grid grid-cols-7 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <Chip
                  key={n}
                  type="radio"
                  name="frequency"
                  checked={count === n}
                  onChange={() => setFrequency(n)}
                  label={`${n} ${n === 1 ? "día" : "días"} por semana`}
                  className="num h-12 text-base"
                >
                  {n}
                </Chip>
              ))}
            </div>
          </section>
          <section>
            <h2 id="days-label" className="label mb-1">
              ¿Qué días?
            </h2>
            <p className="t-meta mb-3">Al elegir el número te proponemos días repartidos. Tócalos para cambiarlos.</p>
            <div role="group" aria-labelledby="days-label" className="flex justify-between gap-1.5">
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
            <p className={`t-meta mt-3 ${count ? "text-ink-2" : "text-warning"}`} aria-live="polite">
              {count
                ? `${count} ${count === 1 ? "día" : "días"} por semana: ${dayNames}. Mejor si dejas un día de descanso entre sesiones.`
                : "Elige al menos un día."}
            </p>
          </section>
          <section>
            <h2 id="session-length" className="label mb-3">
              Duración de cada sesión
            </h2>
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
            <p className="t-meta mt-3">
              {v.sessionMinutes <= 30
                ? "En 30 minutos tu sesión es solo de fuerza: el cardio lo haces aparte, cuando puedas."
                : "Todo cabe en ese tiempo, cardio incluido."}
            </p>
          </section>
        </div>
      );
    }

    case "summary":
      return guidelines && v.goals.length && v.experience && v.activityLevel ? (
        <PlanSummary
          guidelines={guidelines}
          volume={volume}
          profile={{
            goals: normalizeGoals(v.goals),
            experience: v.experience,
            activityLevel: v.activityLevel,
            focusAreas: normalizeFocusAreas(v.focusAreas),
            motivations: v.motivations,
            equipment: normalizeEquipment(v.equipment),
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
    <label className="group flex cursor-pointer flex-col items-center gap-2 rounded-card border border-hairline bg-surface px-3 py-4 text-center shadow-card transition duration-(--dur-fast) hover:border-line-strong active:scale-[0.98] has-[:checked]:border-brand-strong has-[:checked]:bg-brand/6 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/70 motion-reduce:active:scale-100">
      <input type="checkbox" name="focus" checked={checked} onChange={onChange} className="sr-only" />
      <BodyIcon area={area} />
      <span className="t-headline text-sm">{FOCUS_AREA_LABELS[area]}</span>
    </label>
  );
}

function UnitToggle({
  name,
  label,
  options,
  value,
  onChange,
}: {
  name: string;
  label: string;
  options: [string, string][];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-full border border-hairline bg-surface p-1">
      {options.map(([key, text]) => (
        <label
          key={key}
          className="t-meta flex min-h-11 w-16 cursor-pointer items-center justify-center rounded-full font-semibold transition-colors has-[:checked]:bg-raised has-[:checked]:text-ink has-[:checked]:shadow-[inset_0_1px_0_var(--color-highlight)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/70"
        >
          <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} className="sr-only" />
          {text}
        </label>
      ))}
    </div>
  );
}

function WeightUnitToggle({ value, onChange }: { value: "kg" | "lbs"; onChange: (unit: "kg" | "lbs") => void }) {
  return (
    <UnitToggle
      name="weight-unit"
      label="Unidad de peso"
      options={[
        ["kg", "kg"],
        ["lbs", "lbs"],
      ]}
      value={value}
      onChange={(u) => onChange(u as "kg" | "lbs")}
    />
  );
}

function WeightWheel({
  unit,
  kg,
  onChange,
  label,
  visible,
}: {
  unit: "kg" | "lbs";
  kg: number;
  onChange: (kg: number) => void;
  label: string;
  visible?: 3 | 5;
}) {
  return unit === "kg" ? (
    <WheelPicker key="kg" values={WEIGHTS_KG} value={kg} onChange={onChange} format={formatKg} label={label} unit="kg" parse={parseTypedNumber} visible={visible} />
  ) : (
    <WheelPicker
      key="lbs"
      values={WEIGHTS_LB}
      value={Math.round(kg / LB)}
      onChange={(lbs) => onChange(round1(lbs * LB))}
      format={String}
      label={label}
      unit="lbs"
      parse={parseTypedNumber}
      visible={visible}
    />
  );
}
