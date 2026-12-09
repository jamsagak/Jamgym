import { AlertTriangle, BookOpen, Clock, Droplets, Dumbbell, Flame, HeartPulse, Repeat, ShieldCheck, Timer, TrendingDown } from "lucide-react";
import { PHASE_STYLES } from "@/components/cycle/phaseStyles";
import { BMI_BANDS, type BmiBand, type TrainingGuidelines } from "@/domain/bodyMetrics";
import { formatRange, mesocyclePlan } from "@/domain/periodization";
import type { WeightGoalTimeline } from "@/domain/plan";
import {
  ACTIVITY_LABELS,
  EXPERIENCE_LABELS,
  FOCUS_AREA_LABELS,
  GOAL_LABELS,
  MOTIVATION_LABELS,
  type ActivityLevel,
  type Experience,
  type FocusArea,
  type Goal,
  type Motivation,
} from "@/domain/types";
import { WeightRecommendationCard } from "./WeightRecommendation";

const range = (r: { min: number; max: number }, unit = "") => (r.min === r.max ? `${r.min}${unit}` : `${r.min}–${r.max}${unit}`);
const dec = (n: number) => String(n).replace(".", ",");
const minutes = (seconds: number) => dec(Math.round((seconds / 60) * 10) / 10);

const dateFmt = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const formatDate = (date: string) => dateFmt.format(new Date(`${date}T00:00:00Z`));

const BMI_SCALE = BMI_BANDS[BMI_BANDS.length - 1]!.to - BMI_BANDS[0]!.from;

const BAND_COLORS: Record<BmiBand, string> = {
  underweight: "bg-sky-400",
  normal: "bg-lime-400",
  overweight: "bg-amber-400",
  obesity: "bg-rose-400",
};

export interface PlanSummaryProfile {
  /** Every chosen goal; the primary one comes from the guidelines. */
  goals: Goal[];
  experience: Experience;
  activityLevel: ActivityLevel;
  focusAreas: FocusArea[];
  motivations: Motivation[];
  daysPerWeek: number;
  sessionMinutes: number;
}

/** Final onboarding summary. Every number comes from the pure domain guidelines. */
export function PlanSummary({ guidelines: g, profile }: { guidelines: TrainingGuidelines; profile: PlanSummaryProfile }) {
  const n = g.nutrition;
  const rec = g.weightRecommendation;
  const hasRecommendation = Boolean(rec.healthy || rec.bodyFat || rec.milestone || rec.notes.length);
  return (
    <div className="flex flex-col gap-4 pb-4">
      {(g.weightGoal || hasRecommendation) && (
        <Card title="Tu objetivo de peso" icon={<TrendingDown className="size-4 text-lime-300" />}>
          {g.weightGoal && <WeightGoalChart goal={g.weightGoal} />}
          {hasRecommendation && (
            <div className={g.weightGoal ? "mt-3 border-t border-[#1f3157] pt-3" : ""}>
              <h3 className="mb-2 text-xs font-semibold text-slate-300">Peso recomendado</h3>
              <WeightRecommendationCard recommendation={rec} bare />
            </div>
          )}
        </Card>
      )}

      {g.body.bmi !== null && g.body.bmiGauge && (
        <Card title="Índice de masa corporal">
          <div className="flex items-baseline justify-between">
            <span className="text-3xl font-bold text-white tabular-nums">{dec(g.body.bmi)}</span>
            <span className="text-sm font-semibold text-slate-200">{g.body.bmiLabel}</span>
          </div>
          <div className="relative mt-3" role="img" aria-label={`IMC ${dec(g.body.bmi)}: ${g.body.bmiGauge.label}`}>
            <div className="flex h-2.5 overflow-hidden rounded-full">
              {BMI_BANDS.map((b) => (
                <span key={b.band} className={`${BAND_COLORS[b.band]} h-full`} style={{ width: `${((b.to - b.from) / BMI_SCALE) * 100}%` }} />
              ))}
            </div>
            <span
              aria-hidden
              className="absolute -top-1 h-4.5 w-1.5 -translate-x-1/2 rounded-full border-2 border-[#0a0f1a] bg-white"
              style={{ left: `${g.body.bmiGauge.positionPct}%` }}
            />
          </div>
          <div aria-hidden className="mt-1.5 flex text-[11px] text-slate-400">
            {BMI_BANDS.map((b) => (
              <span
                key={b.band}
                style={{ width: `${((b.to - b.from) / BMI_SCALE) * 100}%` }}
                className={b.band === g.body.bmiGauge!.band ? "font-semibold text-white" : ""}
              >
                {b.label}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-400">El IMC es orientativo: no distingue entre músculo y grasa.</p>
        </Card>
      )}

      <Card title="Tu perfil">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <GoalsItem goals={profile.goals} primary={g.goals.primary} />
          <Item label="Experiencia" value={EXPERIENCE_LABELS[profile.experience]} />
          <Item label="Actividad" value={ACTIVITY_LABELS[profile.activityLevel]} />
          <Item label="Enfoque" value={profile.focusAreas.map((a) => FOCUS_AREA_LABELS[a]).join(", ") || "—"} />
        </dl>
        {profile.motivations.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Lo que te motiva">
            {profile.motivations.map((m) => (
              <li key={m} className="rounded-full border border-[#1f3157] px-2.5 py-1 text-xs text-slate-300">
                {MOTIVATION_LABELS[m]}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {n && (
        <Card title="Nutrición orientativa" icon={<Flame className="size-4 text-orange-400" />}>
          <p className="text-3xl font-bold text-white tabular-nums">
            {n.calories.target} <span className="text-base font-medium text-slate-400">kcal al día</span>
          </p>
          <p className="text-sm text-slate-400">
            Rango {range(n.calories)} kcal. {n.calories.explanation}
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <Macro label="Proteína" grams={n.macros.proteinG} pct={n.macros.pct.protein} color="bg-lime-400" />
            <Macro label="Grasas" grams={n.macros.fatG} pct={n.macros.pct.fat} color="bg-amber-400" />
            <Macro label="Carbohidratos" grams={n.macros.carbsG} pct={n.macros.pct.carbs} color="bg-sky-400" />
          </div>
          <p className="mt-2 text-xs text-slate-400">{n.proteinG.explanation}</p>
          <p className="mt-3 flex items-center gap-2 text-sm text-slate-200">
            <Droplets className="size-4 text-sky-400" aria-hidden />
            Agua: ~{dec(n.waterL)} L al día ({n.waterGlasses} vasos de 250 ml)
          </p>
        </Card>
      )}

      <Card title="Tu entrenamiento" icon={<Dumbbell className="size-4 text-lime-300" />}>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat value={`${profile.daysPerWeek}x`} label="por semana" />
          <Stat value={`${profile.sessionMinutes}`} label="min por sesión" icon={<Clock className="size-3.5" aria-hidden />} />
          <Stat value={`${minutes(g.rest.min)}–${minutes(g.rest.max)}`} label="min de descanso" icon={<Timer className="size-3.5" aria-hidden />} />
        </div>
        <p className="mt-3 text-sm font-semibold text-white">{g.split.label}</p>
        <p className="text-sm text-slate-400">{g.split.explanation}</p>
        <p className="mt-2 text-sm text-slate-300">
          {range(g.split.exercisesPerSession)} ejercicios por sesión · {g.split.setsPerExercise} series · {range(g.split.weeklySetsPerMuscle)} series
          semanales por músculo.
        </p>
        <p className="text-sm text-slate-400">{g.reps.explanation}</p>
        <p className="text-sm text-slate-400">
          Descanso entre series: {minutes(g.rest.min)}–{minutes(g.rest.max)} min. {g.rest.explanation}
        </p>
      </Card>

      <Card title="Tu ciclo de 4 semanas" icon={<Repeat className="size-4 text-lime-300" />}>
        <ol className="grid grid-cols-4 gap-1.5 text-center">
          {mesocyclePlan(profile.experience).map((w) => (
            <li key={w.weekInCycle} className="flex flex-col items-center gap-1 rounded-xl bg-[#0c1528] px-1 py-2.5">
              <span className={`h-1.5 w-8 rounded-full ${PHASE_STYLES[w.phase].bar}`} aria-hidden />
              <span className="text-[11px] text-slate-400">Semana {w.weekInCycle}</span>
              <span className="text-sm font-semibold text-white">{w.label}</span>
              <span className="text-[11px] text-slate-400">RPE {formatRange(w.rpeRange)}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-sm text-slate-400">
          Tres semanas subiendo el esfuerzo y una de descarga (menos series y algo menos de peso) para recuperarte. Luego el ciclo se
          repite con pesos de partida más altos.
        </p>
      </Card>

      <Card title="Cardio" icon={<HeartPulse className="size-4 text-rose-400" />}>
        <p className="text-sm text-slate-200">
          {g.cardio.modality}: {range(g.cardio.sessionsPerWeek)} veces por semana, {range(g.cardio.minutesPerSession, " min")}.
        </p>
        <p className="text-sm text-slate-400">{g.cardio.explanation}</p>
      </Card>

      <Card title="Empezamos con cabeza" icon={<ShieldCheck className="size-4 text-amber-300" />}>
        {g.safety.conservativeStart && (
          <p className="text-sm text-slate-200">
            Primeras 2 semanas a esfuerzo RPE {range(g.safety.startRpe)} (te sobran 3–4 repeticiones).
          </p>
        )}
        {g.safety.flags.map((f) => (
          <p key={f.code} className="text-sm text-slate-300">
            {f.message}
          </p>
        ))}
        <p className="text-xs text-slate-400">{g.safety.disclaimer}</p>
      </Card>

      <section className="rounded-2xl border border-dashed border-[#1f3157] p-4 text-xs leading-relaxed text-slate-400">
        <h3 className="mb-1 flex items-center gap-1.5 font-semibold text-slate-300">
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
      <p role="alert" className="flex gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm text-amber-100">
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
          <line key={gy} x1={left} x2={right} y1={gy} y2={gy} stroke="#1f3157" strokeDasharray="3 5" />
        ))}
        {maintain ? (
          <>
            <line x1={left} x2={right} y1={y0} y2={y0} stroke="#a3e635" strokeWidth="3" strokeLinecap="round" />
            <circle cx={left} cy={y0} r="5" fill="#fff" />
            <circle cx={right} cy={y0} r="5" fill="#a3e635" />
            <text x={left} y={y0 - 12} fill="#e2e8f0" fontSize="12" fontWeight="600">
              Hoy · {dec(goal.currentKg)} kg
            </text>
            <text x={right} y={y0 - 12} fill="#a3e635" fontSize="12" fontWeight="600" textAnchor="end">
              Mantener
            </text>
          </>
        ) : (
          <>
            {/* Range between the fast and the slow estimate */}
            <polygon
              points={`${x(0)},${y0} ${x(goal.weeks!.min)},${y1} ${x(weeksMax)},${y1}`}
              fill="#a3e635"
              fillOpacity="0.14"
            />
            <polyline
              points={`${x(0)},${y0} ${x(goal.weeks!.min)},${y1} ${x(weeksMax)},${y1}`}
              fill="none"
              stroke="#a3e635"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <line x1={x(0)} y1={y0} x2={x(weeksMax)} y2={y1} stroke="#a3e635" strokeOpacity="0.6" strokeWidth="2" strokeDasharray="5 5" />
            <circle cx={x(0)} cy={y0} r="5" fill="#fff" />
            <circle cx={x(goal.weeks!.min)} cy={y1} r="4" fill="#a3e635" />
            <circle cx={x(weeksMax)} cy={y1} r="5" fill="#a3e635" />
            <text x={x(0)} y={y0 - 10} fill="#e2e8f0" fontSize="12" fontWeight="600">
              {dec(goal.currentKg)} kg
            </text>
            <text x={right} y={y1 - 10} fill="#a3e635" fontSize="12" fontWeight="600" textAnchor="end">
              {dec(goal.targetKg)} kg
            </text>
          </>
        )}
        <text x={left} y={H - 8} fill="#94a3b8" fontSize="11">
          Hoy
        </text>
        {!maintain && goal.dates && (
          <text x={right} y={H - 8} fill="#94a3b8" fontSize="11" textAnchor="end">
            {formatDate(goal.dates.from)} – {formatDate(goal.dates.to)}
          </text>
        )}
      </svg>
      <p className="mt-1 text-sm text-slate-200">{description}</p>
      {!maintain && goal.weeklyKg && (
        <p className="text-xs text-slate-400">
          Estimación a un ritmo de {dec(goal.weeklyKg.min)}–{dec(goal.weeklyKg.max)} kg por semana. Cada cuerpo responde distinto: es una
          referencia, no una promesa.
        </p>
      )}
    </div>
  );
}

function Card({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1 rounded-2xl border border-[#1f3157] bg-[#111c33] p-4">
      <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-400 uppercase">
        {icon}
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
      <dt className="text-xs text-slate-400">{several ? "Objetivos" : "Objetivo"}</dt>
      <dd className="mt-1">
        <ul className="flex flex-wrap gap-1.5">
          {ordered.map((goal) =>
            goal === primary && several ? (
              <li key={goal} className="rounded-full border border-lime-400 bg-lime-400/10 px-2.5 py-1 text-xs font-semibold text-lime-200">
                {GOAL_LABELS[goal]} <span className="font-normal text-lime-300/80">· principal</span>
              </li>
            ) : (
              <li key={goal} className="rounded-full border border-[#1f3157] px-2.5 py-1 text-xs font-semibold text-white">
                {GOAL_LABELS[goal]}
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
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="font-semibold text-white">{value}</dd>
    </div>
  );
}

function Stat({ value, label, icon }: { value: string; label: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-[#0c1528] px-2 py-3">
      <p className="text-2xl font-bold text-lime-300 tabular-nums">{value}</p>
      <p className="flex items-center justify-center gap-1 text-[11px] text-slate-400">
        {icon}
        {label}
      </p>
    </div>
  );
}

function Macro({ label, grams, pct, color }: { label: string; grams: number; pct: number; color: string }) {
  return (
    <div className="rounded-xl bg-[#0c1528] p-2.5">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="text-xl font-bold text-white tabular-nums">
        {grams}
        <span className="text-xs font-medium text-slate-400"> g</span>
      </p>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#1f3157]" aria-hidden>
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-slate-400">{pct} % kcal</p>
    </div>
  );
}
