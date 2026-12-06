import { Activity, Droplets, Dumbbell, Flame, HeartPulse, ShieldAlert, Utensils } from "lucide-react";
import type { TrainingGuidelines } from "@/domain/bodyMetrics";

const range = (r: { min: number; max: number }, unit = "") => (r.min === r.max ? `${r.min}${unit}` : `${r.min}–${r.max}${unit}`);

/** Presentational summary of the computed training guidelines. */
export function GuidelinesSummary({ guidelines: g }: { guidelines: TrainingGuidelines }) {
  return (
    <div className="flex flex-col gap-3">
      {g.body.bmi !== null && (
        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat label="IMC" value={String(g.body.bmi)} hint={g.body.bmiLabel ?? ""} />
          <Stat label="Basal" value={g.body.bmrKcal ? `${g.body.bmrKcal}` : "—"} hint="kcal/día" />
          <Stat label="Gasto total" value={g.body.tdeeKcal ? `${g.body.tdeeKcal}` : "—"} hint="kcal/día" />
        </div>
      )}

      {g.nutrition && (
        <Block icon={<Utensils className="size-4 text-amber-300" />} title="Nutrición orientativa">
          <p className="flex items-center gap-1.5">
            <Flame className="size-4 text-orange-400" />
            <strong>{g.nutrition.calories.target} kcal</strong>
            <span className="text-zinc-500">({range(g.nutrition.calories)})</span>
          </p>
          <p className="text-zinc-400">{g.nutrition.calories.explanation}</p>
          <p>
            Proteína: <strong>{g.nutrition.proteinG.target} g</strong>{" "}
            <span className="text-zinc-500">({range(g.nutrition.proteinG, " g")})</span>
          </p>
          <p className="text-zinc-400">{g.nutrition.proteinG.explanation}</p>
          <p className="flex items-center gap-1.5">
            <Droplets className="size-4 text-sky-400" /> Agua: ~{g.nutrition.waterL} L al día
          </p>
        </Block>
      )}

      <Block icon={<Dumbbell className="size-4 text-lime-300" />} title={`Rutina: ${g.split.label}`}>
        <p className="text-zinc-400">{g.split.explanation}</p>
        <p>
          {range(g.split.exercisesPerSession)} ejercicios por sesión · {g.split.setsPerExercise} series · {range(g.split.weeklySetsPerMuscle)}{" "}
          series semanales por músculo
        </p>
        <p className="text-zinc-400">{g.reps.explanation}</p>
      </Block>

      <Block icon={<HeartPulse className="size-4 text-rose-400" />} title="Cardio">
        <p>
          {g.cardio.modality}: {range(g.cardio.sessionsPerWeek)} veces por semana, {range(g.cardio.minutesPerSession, " min")}
        </p>
        <p className="text-zinc-400">{g.cardio.explanation}</p>
      </Block>

      {(g.safety.conservativeStart || g.safety.flags.length > 0) && (
        <Block icon={<ShieldAlert className="size-4 text-amber-300" />} title="Empezamos con cabeza">
          {g.safety.conservativeStart && (
            <p className="flex items-center gap-1.5">
              <Activity className="size-4 text-lime-300" /> Primeras 2 semanas a esfuerzo RPE {range(g.safety.startRpe)} (te sobran
              3–4 repeticiones).
            </p>
          )}
          {g.safety.flags.map((f) => (
            <p key={f.code} className="text-zinc-300">
              {f.message}
            </p>
          ))}
        </Block>
      )}
      <p className="text-xs text-zinc-500">{g.safety.disclaimer}</p>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2">
      <p className="label">{label}</p>
      <p className="text-lg font-bold text-lime-300">{value}</p>
      <p className="text-[11px] text-zinc-500">{hint}</p>
    </div>
  );
}

function Block({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-sm">
      <h3 className="mb-1.5 flex items-center gap-2 font-semibold">
        {icon} {title}
      </h3>
      <div className="flex flex-col gap-1">{children}</div>
    </section>
  );
}
