import { ArrowLeft, Footprints, HeartPulse, Moon, Scale, Watch } from "lucide-react";
import Link from "next/link";
import { DayBars, WeightChart } from "@/components/body/BodyCharts";
import { RecoveryCard } from "@/components/body/RecoveryCard";
import { WeightForm } from "@/components/body/WeightForm";
import { WatchBadge } from "@/components/health/WatchBadge";
import { DAY_NAMES_ES, isoDayOfWeek } from "@/domain/dates";
import { STEPS_GOAL } from "@/domain/missions";
import { formatSleep } from "@/domain/recovery";
import { getBodyOverview } from "@/server/body/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cuerpo" };

const shortDay = (date: string) => (DAY_NAMES_ES[isoDayOfWeek(date)] ?? "").slice(0, 2);
const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("es")} kg`;

export default async function BodyPage() {
  const user = await requireUser();
  const body = await getBodyOverview(user.id);
  const { trend, last7 } = body;
  const hasSteps = last7.some((d) => d.steps !== null);
  const hasSleep = last7.some((d) => d.sleepMinutes !== null);
  const hasHr = last7.some((d) => d.restingHr !== null);

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-2">
        <Link href="/perfil" className="btn-secondary px-2 py-2" aria-label="Volver a Perfil">
          <ArrowLeft className="size-4" />
        </Link>
        <h1 className="text-2xl font-bold">Cuerpo</h1>
      </header>

      {body.recovery && <RecoveryCard hint={body.recovery} />}

      <section className="card flex flex-col gap-1">
        <p className="flex items-center gap-2 text-sm text-muted">
          <Scale className="size-4 text-accent" /> Peso actual
        </p>
        {trend ? (
          <>
            <p className="num text-3xl font-bold">
              {trend.latestKg.toLocaleString("es")} <span className="text-lg font-medium text-muted">kg</span>
            </p>
            <p className="text-sm text-muted">
              {trend.latestOn}
              {trend.change7dKg !== null && ` · 7 días: ${signed(trend.change7dKg)}`}
              {trend.change30dKg !== null && ` · 30 días: ${signed(trend.change30dKg)}`}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">Aún no hay pesos registrados.</p>
        )}
        {body.targetBand && (
          <p className="text-xs text-faint">
            Banda recomendada: {body.targetBand.min}–{body.targetBand.max} kg ({body.targetBand.label})
          </p>
        )}
      </section>

      <WeightForm today={body.today} lastKg={trend?.latestKg ?? null} />

      {body.weights.length > 0 && (
        <section>
          <h2 className="section-title">Evolución del peso</h2>
          <div className="card">
            <WeightChart
              points={body.weights.map((w) => ({ date: w.measuredOn, label: w.measuredOn.slice(5), weightKg: w.weightKg }))}
              band={body.targetBand}
              targetKg={body.targetWeightKg}
            />
            {body.targetBand && <p className="mt-2 text-xs text-faint">La franja verde es tu banda de peso recomendada.</p>}
          </div>
          <ul className="card mt-2 flex flex-col divide-y divide-line py-1 text-sm">
            {[...body.weights]
              .reverse()
              .slice(0, 5)
              .map((w) => (
                <li key={w.id} className="flex items-center justify-between py-2">
                  <span className="text-muted">{w.measuredOn}</span>
                  <span className="flex items-center gap-2 font-medium">
                    {w.source === "google_health" && <WatchBadge />}
                    {w.weightKg.toLocaleString("es")} kg
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}

      {hasSteps && (
        <section>
          <h2 className="section-title">
            <Footprints className="size-4 text-accent" /> Pasos (7 días)
          </h2>
          <div className="card">
            <DayBars
              days={last7.map((d) => ({ date: d.date, label: shortDay(d.date), value: d.steps }))}
              unit="pasos"
              goal={STEPS_GOAL}
              goalLabel="7.000"
            />
          </div>
        </section>
      )}

      {(hasSleep || hasHr) && (
        <section>
          <h2 className="section-title">
            <Moon className="size-4 text-info" /> Sueño y pulso en reposo (7 días)
          </h2>
          <ul className="card flex flex-col divide-y divide-line py-1 text-sm">
            {[...last7].reverse().map((d) => (
              <li key={d.date} className="flex items-center justify-between gap-2 py-2">
                <span className="w-24 text-muted">
                  {shortDay(d.date)} {d.date.slice(5)}
                </span>
                <span className="flex flex-1 items-center gap-1">
                  <Moon className="size-3.5 text-info" aria-hidden="true" />
                  {d.sleepMinutes !== null ? formatSleep(d.sleepMinutes) : <span className="text-dim">—</span>}
                </span>
                <span className="flex items-center gap-1">
                  <HeartPulse className="size-3.5 text-rose-300" aria-hidden="true" />
                  {d.restingHr !== null ? `${d.restingHr} lpm` : <span className="text-dim">—</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {body.watchWorkouts.length > 0 && (
        <section>
          <h2 className="section-title">
            <Watch className="size-4 text-info" /> Entrenos del reloj
          </h2>
          <ul className="card flex flex-col divide-y divide-line py-1 text-sm">
            {body.watchWorkouts.map((w) => (
              <li key={w.workoutId} className="py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{w.exerciseName ?? w.title}</span>
                  <WatchBadge />
                </div>
                <p className="text-muted">
                  {w.performedOn}
                  {w.durationMin !== null && ` · ${w.durationMin} min`}
                  {w.distanceKm ? ` · ${w.distanceKm} km` : ""}
                  {w.avgHeartRate ? ` · FC ${w.avgHeartRate} lpm` : ""}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!hasSteps && !hasSleep && !hasHr && (
        <p className="card text-sm text-muted">
          Conecta tu reloj en{" "}
          <Link href="/perfil#google-health" className="text-accent underline">
            Perfil → Google Health
          </Link>{" "}
          para ver tus pasos, sueño y pulso en reposo.
        </p>
      )}
    </main>
  );
}
