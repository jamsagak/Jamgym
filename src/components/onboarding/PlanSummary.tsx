import { AlertTriangle, BookOpen, Clock, Droplets, Dumbbell, Flame, HeartPulse, Repeat, ShieldCheck, Timer, TrendingDown } from "lucide-react";
import { PHASE_STYLES } from "@/components/cycle/phaseStyles";
import { BMI_BANDS, type BmiBand, type TrainingGuidelines } from "@/domain/bodyMetrics";
import { formatRange, mesocyclePlan } from "@/domain/periodization";
import type { WeightGoalTimeline } from "@/domain/plan";
import type { RoutineVolume } from "@/domain/routineBuilder";
import {
  ACTIVITY_LABELS,
  EQUIPMENT_ITEM_LABELS,
  EXPERIENCE_LABELS,
  FOCUS_AREA_LABELS,
  GOAL_TITLES,
  MOTIVATION_LABELS,
  MUSCLE_GROUP_LABELS,
  type ActivityLevel,
  type EquipmentItem,
  type Experience,
  type FocusArea,
  type Goal,
  type Motivation,
  type MuscleGroup,
} from "@/domain/types";
import { WeightRecommendationCard } from "./WeightRecommendation";

const dec = (n: number) => String(n).replace(".", ",");
const range = (r: { min: number; max: number }, unit = "") => (r.min === r.max ? `${dec(r.min)}${unit}` : `${dec(r.min)}–${dec(r.max)}${unit}`);
const minutes = (seconds: number) => dec(Math.round((seconds / 60) * 10) / 10);

const dateFmt = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const formatDate = (date: string) => dateFmt.format(new Date(`${date}T00:00:00Z`));

const BMI_SCALE = BMI_BANDS[BMI_BANDS.length - 1]!.to - BMI_BANDS[0]!.from;

const BAND_COLORS: Record<BmiBand, string> = {
  underweight: "bg-info",
  normal: "bg-success",
  overweight: "bg-warning",
  obesity: "bg-danger",
};

export interface PlanSummaryProfile {
  /** Every chosen goal; the primary one comes from the guidelines. */
  goals: Goal[];
  experience: Experience;
  activityLevel: ActivityLevel;
  focusAreas: FocusArea[];
  motivations: Motivation[];
  equipment: EquipmentItem[];
  daysPerWeek: number;
  sessionMinutes: number;
}

/** Muscle groups in the order the weekly volume is listed. */
const VOLUME_MUSCLES: MuscleGroup[] = ["chest", "back", "shoulders", "legs", "glutes", "biceps", "triceps", "core"];

const equipmentText = (items: EquipmentItem[]) =>
  items.includes("full_gym") ? EQUIPMENT_ITEM_LABELS.full_gym : items.map((i) => EQUIPMENT_ITEM_LABELS[i]).join(", ") || "—";

/**
 * Final onboarding summary. Every number comes from the pure domain guidelines, and the
 * training volume from the starter routine the server will build with the same answers.
 */
export function PlanSummary({
  guidelines: g,
  profile,
  volume,
}: {
  guidelines: TrainingGuidelines;
  profile: PlanSummaryProfile;
  /** Volume of the routine that will be created; null when it cannot be built here. */
  volume: RoutineVolume | null;
}) {
  const n = g.nutrition;
  const rec = g.weightRecommendation;
  const hasRecommendation = Boolean(rec.healthy || rec.bodyFat || rec.milestone || rec.notes.length);
  return (
    <div className="flex flex-col gap-4 pb-4">
      {(g.weightGoal || hasRecommendation) && (
        <Card title="Tu objetivo de peso" icon={<TrendingDown />}>
          {g.weightGoal && <WeightGoalChart goal={g.weightGoal} />}
          {hasRecommendation && (
            <div className={g.weightGoal ? "mt-3 border-t border-hairline pt-3" : ""}>
              <h3 className="t-eyebrow mb-2">Peso recomendado</h3>
              <WeightRecommendationCard recommendation={rec} bare />
            </div>
          )}
        </Card>
      )}

      {g.body.bmi !== null && g.body.bmiGauge && (
        <Card title="Índice de masa corporal">
          <div className="flex items-baseline justify-between">
            <span className="num-display text-stat text-ink">{dec(g.body.bmi)}</span>
            <span className="t-headline text-[15px]">{g.body.bmiLabel}</span>
          </div>
          <div className="relative mt-3" role="img" aria-label={`IMC ${dec(g.body.bmi)}: ${g.body.bmiGauge.label}`}>
            <div className="flex h-2.5 overflow-hidden rounded-full">
              {BMI_BANDS.map((b) => (
                <span key={b.band} className={`${BAND_COLORS[b.band]} h-full`} style={{ width: `${((b.to - b.from) / BMI_SCALE) * 100}%` }} />
              ))}
            </div>
            <span
              aria-hidden
              className="absolute -top-1 h-4.5 w-1.5 -translate-x-1/2 rounded-full border-2 border-canvas bg-ink"
              style={{ left: `${g.body.bmiGauge.positionPct}%` }}
            />
          </div>
          <div aria-hidden className="mt-1.5 flex text-[11px] text-muted">
            {BMI_BANDS.map((b) => (
              <span
                key={b.band}
                style={{ width: `${((b.to - b.from) / BMI_SCALE) * 100}%` }}
                className={b.band === g.body.bmiGauge!.band ? "font-semibold text-ink" : ""}
              >
                {b.label}
              </span>
            ))}
          </div>
          <p className="t-meta mt-2">El IMC es orientativo: no distingue entre músculo y grasa.</p>
        </Card>
      )}
      {g.body.bmi !== null && g.body.minor && (
        <Card title="Índice de masa corporal">
          <div className="flex items-baseline justify-between">
            <span className="num-display text-stat text-ink">{dec(g.body.bmi)}</span>
            <span className="t-headline text-[15px]">Categorías: no aplican</span>
          </div>
          <p className="t-meta mt-2">
            Las categorías de IMC de adultos no aplican antes de los 18 años: se valora con percentiles por edad y sexo. Consúltalo con tu
            médico.
          </p>
        </Card>
      )}

      <Card title="Tu perfil">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-4 text-body">
          <GoalsItem goals={profile.goals} primary={g.goals.primary} />
          <Item label="Experiencia" value={EXPERIENCE_LABELS[profile.experience]} />
          <Item label="Actividad" value={ACTIVITY_LABELS[profile.activityLevel]} />
          <Item label="Enfoque" value={profile.focusAreas.map((a) => FOCUS_AREA_LABELS[a]).join(", ") || "—"} />
          <Item label="Material" value={equipmentText(profile.equipment)} />
        </dl>
        {profile.motivations.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Lo que te motiva">
            {profile.motivations.map((m) => (
              <li key={m} className="chip">
                {MOTIVATION_LABELS[m]}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {n && (
        <Card title="Nutrición orientativa" icon={<Flame />}>
          <p className="num-display text-stat text-ink">
            {n.calories.target} <span className="font-sans text-base font-medium text-muted">kcal al día</span>
          </p>
          <p className="t-meta mt-1">
            Rango {range(n.calories)} kcal. {n.calories.explanation}
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Macro label="Proteína" grams={n.macros.proteinG} pct={n.macros.pct.protein} color="bg-brand" />
            <Macro label="Grasas" grams={n.macros.fatG} pct={n.macros.pct.fat} color="bg-reward" />
            <Macro label="Carbohidratos" grams={n.macros.carbsG} pct={n.macros.pct.carbs} color="bg-info" />
          </div>
          <p className="t-meta mt-2">{n.proteinG.explanation}</p>
          <p className="t-body mt-3 flex items-center gap-2 text-ink">
            <Droplets className="size-4 text-info" aria-hidden />
            Agua: ~{dec(n.waterL)} L al día ({n.waterGlasses} vasos de 250 ml)
          </p>
        </Card>
      )}

      <Card title="Tu entrenamiento" icon={<Dumbbell />}>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat value={`${profile.daysPerWeek}x`} label="por semana" />
          <Stat value={`${profile.sessionMinutes}`} label="min por sesión" icon={<Clock className="size-3.5" aria-hidden />} />
          <Stat value={`${minutes(g.rest.min)}–${minutes(g.rest.max)}`} label="min de descanso" icon={<Timer className="size-3.5" aria-hidden />} />
        </div>
        <p className="t-headline mt-4 text-[15px]">{g.split.label}</p>
        <p className="t-meta">{g.split.explanation}</p>
        {volume?.exercisesPerDay && volume.setsPerExercise ? (
          <>
            <p className="t-body mt-2">
              {range(volume.exercisesPerDay)} ejercicios de fuerza por sesión · {range(volume.setsPerExercise)} series por ejercicio.
            </p>
            <h3 className="t-eyebrow mt-3 mb-1.5">Series a la semana por músculo</h3>
            <ul className="flex flex-wrap gap-1.5" aria-label="Series a la semana por músculo">
              {VOLUME_MUSCLES.filter((m) => volume.setsByMuscle[m]).map((m) => (
                <li key={m} className="chip">
                  {MUSCLE_GROUP_LABELS[m]} <span className="num font-semibold text-ink">{volume.setsByMuscle[m]}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="t-body mt-2">
            {range(g.split.exercisesPerSession)} ejercicios por sesión · {g.split.setsPerExercise} series por ejercicio.
          </p>
        )}
        <p className="t-meta mt-2">{g.reps.explanation}</p>
        <p className="text-sm text-muted">
          Descanso entre series: {minutes(g.rest.min)}–{minutes(g.rest.max)} min. {g.rest.explanation}
        </p>
      </Card>

      <Card title="Tu ciclo de 4 semanas" icon={<Repeat />}>
        <ol className="grid grid-cols-4 gap-1.5 text-center">
          {mesocyclePlan(profile.experience).map((w) => (
            <li key={w.weekInCycle} className="flex flex-col items-center gap-1 rounded-control bg-tint px-1 py-2.5 ring-1 ring-hairline">
              <span className={`h-1.5 w-8 rounded-full ${PHASE_STYLES[w.phase].bar}`} aria-hidden />
              <span className="text-[11px] text-muted">Semana {w.weekInCycle}</span>
              <span className="t-headline text-sm">{w.label}</span>
              <span className="text-[11px] text-muted">RPE {formatRange(w.rpeRange)}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-sm text-muted">
          Tres semanas subiendo el esfuerzo y una de descarga (menos series y algo menos de peso) para recuperarte. Luego el ciclo se
          repite con pesos de partida más altos.
        </p>
      </Card>

      <Card title="Cardio" icon={<HeartPulse />}>
        <p className="t-body text-ink">
          {g.cardio.modality}: {range(g.cardio.sessionsPerWeek)} veces por semana, {range(g.cardio.minutesPerSession, " min")}.
        </p>
        <p className="t-meta">{g.cardio.explanation}</p>
        <p className="t-meta mt-1">
          {volume && volume.cardioDays > 0
            ? `${volume.cardioDays} de tus sesiones terminan con cardio, ajustado para que no pasen de ${profile.sessionMinutes} min. El resto, hazlo cuando puedas.`
            : `Tus sesiones de ${profile.sessionMinutes} min son de fuerza: el cardio va aparte, en tus días libres o cuando puedas.`}
        </p>
      </Card>

      <Card title="Empezamos con cabeza" icon={<ShieldCheck />}>
        {g.safety.conservativeStart && (
          <p className="t-body text-ink">
            Primeras 2 semanas a esfuerzo RPE {range(g.safety.startRpe)} (te sobran 3–4 repeticiones). Después, el esfuerzo sube con tu
            ciclo.
          </p>
        )}
        {g.safety.flags.map((f) => (
          <p key={f.code} className="t-body">
            {f.message}
          </p>
        ))}
        <p className="t-meta">{g.safety.disclaimer}</p>
      </Card>

      <section className="rounded-card border border-dashed border-line-strong p-4 text-xs leading-relaxed text-muted">
        <h3 className="mb-1 flex items-center gap-1.5 font-semibold text-ink-2">
          <BookOpen className="size-3.5" aria-hidden /> Fuentes
        </h3>
        <p>
          Gasto energético: ecuación de Mifflin–St Jeor (Katch–McArdle si indicas tu % de grasa) por un factor de actividad. Categorías de
          IMC: CDC (bajo peso &lt; 18,5; normal 18,5–24,9; sobrepeso 25–29,9; obesidad ≥ 30). Plazos estimados con ritmos conservadores:
          perder 0,5–1 % del peso por semana o ganar 0,25–0,5 %.
        </p>
      </section>
    </div>
  );
}

/** Current → target weight with the estimated range (fast and slow conservative rates). */
export function WeightGoalChart({ goal }: { goal: WeightGoalTimeline }) {
  if (goal.kind === "unrealistic") {
    return (
      <p role="alert" className="t-meta flex gap-2 rounded-control border border-warning/30 bg-warning/10 p-3 text-warning-soft">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        {goal.warning}
      </p>
    );
  }

  const W = 320;
  const H = 150;
  const left = 10;
  const right = W - 10;
  const top = 30;
  const bottom = H - 34;
  const maintain = goal.kind === "maintain" || !goal.weeks;
  const lo = Math.min(goal.currentKg, goal.targetKg);
  const hi = Math.max(goal.currentKg, goal.targetKg);
  const y = (kg: number) => (maintain || hi === lo ? (top + bottom) / 2 : bottom - ((kg - lo) / (hi - lo)) * (bottom - top));
  const weeksMax = goal.weeks?.max ?? 1;
  const x = (week: number) => left + (week / weeksMax) * (right - left);
  const y0 = y(goal.currentKg);
  const y1 = y(goal.targetKg);

  const description = maintain
    ? `Mantener tu peso actual de ${dec(goal.currentKg)} kg.`
    : `De ${dec(goal.currentKg)} kg a ${dec(goal.targetKg)} kg en ${range(goal.weeks!)} semanas${
        goal.dates ? `, aproximadamente entre el ${formatDate(goal.dates.from)} y el ${formatDate(goal.dates.to)}` : ""
      }.`;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={description}>
        {/* Guide lines */}
        {[top, (top + bottom) / 2, bottom].map((gy) => (
          <line key={gy} x1={left} x2={right} y1={gy} y2={gy} className="stroke-line-strong" strokeDasharray="3 5" />
        ))}
        {maintain ? (
          <>
            <line x1={left} x2={right} y1={y0} y2={y0} className="stroke-brand-strong" strokeWidth="3" strokeLinecap="round" />
            <circle cx={left} cy={y0} r="5" className="fill-ink" />
            <circle cx={right} cy={y0} r="5" className="fill-brand-strong" />
            <text x={left} y={y0 - 12} className="fill-ink" fontSize="12" fontWeight="600">
              Hoy · {dec(goal.currentKg)} kg
            </text>
            <text x={right} y={y0 - 12} className="fill-brand-strong" fontSize="12" fontWeight="600" textAnchor="end">
              Mantener
            </text>
          </>
        ) : (
          <>
            {/* Range between the fast and the slow estimate */}
            <polygon
              points={`${x(0)},${y0} ${x(goal.weeks!.min)},${y1} ${x(weeksMax)},${y1}`}
              className="fill-brand-strong"
              fillOpacity="0.14"
            />
            <polyline
              points={`${x(0)},${y0} ${x(goal.weeks!.min)},${y1} ${x(weeksMax)},${y1}`}
              fill="none"
              className="stroke-brand-strong"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <line x1={x(0)} y1={y0} x2={x(weeksMax)} y2={y1} className="stroke-brand-strong" strokeOpacity="0.6" strokeWidth="2" strokeDasharray="5 5" />
            <circle cx={x(0)} cy={y0} r="5" className="fill-ink" />
            <circle cx={x(goal.weeks!.min)} cy={y1} r="4" className="fill-brand-strong" />
            <circle cx={x(weeksMax)} cy={y1} r="5" className="fill-brand-strong" />
            <text x={x(0)} y={y0 - 10} className="fill-ink" fontSize="12" fontWeight="600">
              {dec(goal.currentKg)} kg
            </text>
            <text x={right} y={y1 - 10} className="fill-brand-strong" fontSize="12" fontWeight="600" textAnchor="end">
              {dec(goal.targetKg)} kg
            </text>
          </>
        )}
        <text x={left} y={H - 8} className="fill-muted" fontSize="11">
          Hoy
        </text>
        {!maintain && goal.dates && (
          <text x={right} y={H - 8} className="fill-muted" fontSize="11" textAnchor="end">
            {formatDate(goal.dates.from)} – {formatDate(goal.dates.to)}
          </text>
        )}
      </svg>
      <p className="t-body mt-1 text-ink">{description}</p>
      {!maintain && goal.weeklyKg && (
        <p className="text-xs text-muted">
          Estimación a un ritmo de {dec(goal.weeklyKg.min)}–{dec(goal.weeklyKg.max)} kg por semana. Cada cuerpo responde distinto: es una
          referencia, no una promesa.
        </p>
      )}
    </div>
  );
}

function Card({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card flex flex-col gap-1">
      <h2 className="t-label mb-2 flex items-center gap-2 font-sans">
        {icon && (
          <span className="text-muted [&>svg]:size-4 [&>svg]:stroke-[1.75]" aria-hidden>
            {icon}
          </span>
        )}
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Chosen goals with the primary one first and marked (it may be derived, e.g. fat loss + muscle → recomposition). */
function GoalsItem({ goals, primary }: { goals: Goal[]; primary: Goal }) {
  const ordered = [primary, ...goals.filter((x) => x !== primary)];
  const several = ordered.length > 1;
  return (
    <div className="col-span-2">
      <dt className="t-eyebrow">{several ? "Objetivos" : "Objetivo"}</dt>
      <dd className="mt-1">
        <ul className="flex flex-wrap gap-1.5">
          {ordered.map((goal) =>
            goal === primary && several ? (
              <li key={goal} className="chip bg-ink font-semibold text-canvas">
                {GOAL_TITLES[goal]} <span className="font-normal opacity-70">· principal</span>
              </li>
            ) : (
              <li key={goal} className="chip font-semibold text-ink">
                {GOAL_TITLES[goal]}
              </li>
            ),
          )}
        </ul>
      </dd>
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="t-eyebrow">{label}</dt>
      <dd className="mt-1 font-semibold text-ink">{value}</dd>
    </div>
  );
}

function Stat({ value, label, icon }: { value: string; label: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-control bg-tint px-2 py-3 ring-1 ring-hairline">
      <p className="num-display text-[28px] leading-none text-ink">{value}</p>
      <p className="mt-1.5 flex items-center justify-center gap-1 text-[11px] text-muted">
        {icon}
        {label}
      </p>
    </div>
  );
}

function Macro({ label, grams, pct, color }: { label: string; grams: number; pct: number; color: string }) {
  return (
    <div className="rounded-control bg-tint p-2.5 ring-1 ring-hairline">
      <p className="t-eyebrow">{label}</p>
      <p className="num-display mt-1 text-2xl text-ink">
        {grams}
        <span className="font-sans text-xs font-medium text-muted"> g</span>
      </p>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-track" aria-hidden>
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="num mt-1 text-[11px] text-muted">{pct} % kcal</p>
    </div>
  );
}
