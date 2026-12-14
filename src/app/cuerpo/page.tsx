import { HeartPulse, Moon, Watch } from "lucide-react";
import Link from "next/link";
import { DayBars, WeightChart } from "@/components/body/BodyCharts";
import { RecoveryCard } from "@/components/body/RecoveryCard";
import { WeighInRow, WeightSheetButton } from "@/components/body/WeightForm";
import { WatchBadge } from "@/components/health/WatchBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { StatTile } from "@/components/ui/StatTile";
import { formatDayLabel } from "@/domain/dates";
import { STEPS_GOAL } from "@/domain/missions";
import { formatSleep } from "@/domain/recovery";
import { getBodyOverview } from "@/server/body/service";
import { isHealthEnabled } from "@/server/health/config";
import { requireUser } from "@/server/users/currentUser";
import { formatDecimal } from "@/lib/formatNumber";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cuerpo" };

const kg = formatDecimal;
/** "+0,4" / "−0,7" (true minus sign) / "0". */
const signed = (n: number) => (n > 0 ? `+${kg(n)}` : n < 0 ? `−${kg(Math.abs(n))}` : "0");
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const HISTORY_PREVIEW = 3;

export default async function BodyPage() {
  const user = await requireUser();
  const body = await getBodyOverview(user.id);
  const { trend, last7 } = body;
  const hasSteps = last7.some((d) => d.steps !== null);
  const hasSleep = last7.some((d) => d.sleepMinutes !== null);
  const hasHr = last7.some((d) => d.restingHr !== null);

  // Presentation-only derivations from the loaded data.
  const change7 = trend?.change7d ?? null;
  const change30 = trend?.change30d ?? null;
  const goalDirection = trend && body.targetWeightKg !== null ? Math.sign(body.targetWeightKg - trend.latestKg) : null;
  const towardGoal = change7 !== null && change7.kg !== 0 && (goalDirection === null || Math.sign(change7.kg) === goalDirection);
  /** "7 días" only when the compared weigh-in is about a week back; else its real span ("11 días"). */
  const spanLabel = (c: { days: number; onTarget: boolean }, target: number) =>
    c.onTarget ? `${target} días` : c.days === 1 ? "1 día" : `${c.days} días`;
  const history = [...body.weights].reverse(); // newest first
  const latestSteps = [...last7].reverse().find((d) => d.steps !== null);
  const latestSleep = [...last7].reverse().find((d) => d.sleepMinutes !== null);

  const historyRow = (w: (typeof history)[number], i: number) => {
    const older = history[i + 1];
    const delta = older ? Math.round((w.weightKg - older.weightKg) * 10) / 10 : null;
    return (
      <li key={w.id}>
        <WeighInRow
          entry={{ id: w.id, weightKg: w.weightKg, measuredOn: w.measuredOn }}
          today={body.today}
          canDelete={body.canDeleteWeighIn}
          label={`${capitalize(formatDayLabel(w.measuredOn, "header"))}: ${kg(w.weightKg)} kg`}
        >
          <span className="t-headline flex-1 text-[15px]">{formatDayLabel(w.measuredOn, "short")}</span>
          {w.source === "google_health" && <WatchBadge />}
          {delta !== null && <span className="t-meta num w-16 text-right">{signed(delta)}</span>}
          <span className="w-20 text-right">
            <span className="num font-bold text-ink">{kg(w.weightKg)}</span> <span className="t-meta">kg</span>
          </span>
        </WeighInRow>
      </li>
    );
  };

  return (
    <main>
      <PageHeader
        title="Cuerpo"
        back={{ fallback: "/perfil", label: "Volver a Perfil" }}
        action={trend ? <WeightSheetButton today={body.today} lastKg={trend.latestKg} /> : undefined}
      />
      <div className="flex flex-col gap-8">
        <section className="card-hero" aria-label="Peso actual">
          <p className="t-eyebrow">Peso actual</p>
          {trend ? (
            <>
              <p className="mt-2 flex items-baseline gap-1.5">
                <span className="num-display text-stat text-accent">{kg(trend.latestKg)}</span>
                <span className="t-meta text-base">kg</span>
              </p>
              {(change7 !== null || change30 !== null) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {change7 !== null && (
                    <span className={towardGoal ? "chip-success" : "chip"}>
                      <span className="num">{change7.kg === 0 ? "Sin cambios" : `${signed(change7.kg)} kg`}</span> · {spanLabel(change7, 7)}
                    </span>
                  )}
                  {change30 !== null && (
                    <span className="chip">
                      <span className="num">{change30.kg === 0 ? "Sin cambios" : `${signed(change30.kg)} kg`}</span> · {spanLabel(change30, 30)}
                    </span>
                  )}
                </div>
              )}
              <p className="t-meta mt-3 text-ink-2">Último registro: {formatDayLabel(trend.latestOn, "header")}</p>
            </>
          ) : (
            <>
              <p className="t-title mt-2 text-[22px]">Aún no hay pesos registrados.</p>
              <div className="mt-5">
                <WeightSheetButton today={body.today} lastKg={null} variant="primary" />
              </div>
            </>
          )}
        </section>

        {body.recovery && <RecoveryCard hint={body.recovery} />}

        {body.weights.length > 0 && (
          <section>
            <SectionHeader title="Evolución del peso" />
            <div className="card px-3 pt-4 pb-3">
              <WeightChart
                points={body.weights.map((w) => ({
                  date: w.measuredOn,
                  label: formatDayLabel(w.measuredOn, "short"),
                  weightKg: w.weightKg,
                }))}
                band={body.targetBand}
                targetKg={body.targetWeightKg}
              />
              {body.targetBand && (
                <p className="t-meta mt-2 px-1" title={body.targetBand.label}>
                  Rango saludable para tu altura:{" "}
                  <span className="num text-ink-2">
                    {kg(body.targetBand.min)}–{kg(body.targetBand.max)}
                  </span>{" "}
                  kg
                </p>
              )}
            </div>

            <div className="mt-3">
              <WeightSheetButton today={body.today} lastKg={trend?.latestKg ?? null} variant="inline" />
            </div>
            <ul className="list-group mt-3">{history.slice(0, HISTORY_PREVIEW).map(historyRow)}</ul>
            {history.length > HISTORY_PREVIEW && (
              <details className="group mt-3">
                <summary className="btn-ghost min-h-11 w-full cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">Ver todo el historial</span>
                  <span className="hidden group-open:inline">Ocultar historial</span>
                </summary>
                <ul className="list-group mt-2">{history.slice(HISTORY_PREVIEW).map((w, i) => historyRow(w, i + HISTORY_PREVIEW))}</ul>
              </details>
            )}
          </section>
        )}

        {(latestSteps || latestSleep) && (
          <div className="grid grid-cols-2 gap-3">
            {latestSteps && latestSteps.steps !== null && (
              <StatTile label={`Pasos · ${formatDayLabel(latestSteps.date, "short")}`} value={formatDecimal(latestSteps.steps)} />
            )}
            {latestSleep && latestSleep.sleepMinutes !== null && (
              <StatTile
                label={`Sueño · ${formatDayLabel(latestSleep.date, "short")}`}
                value={<span className="text-heart">{formatSleep(latestSleep.sleepMinutes)}</span>}
              />
            )}
          </div>
        )}

        {hasSteps && (
          <section>
            <SectionHeader title="Pasos (7 días)" />
            <div className="card px-3 pt-4 pb-3">
              <DayBars
                days={last7.map((d) => ({
                  date: d.date,
                  label: formatDayLabel(d.date, "weekday"),
                  value: d.steps,
                }))}
                unit="pasos"
                goal={STEPS_GOAL}
                goalLabel="7.000"
              />
            </div>
          </section>
        )}

        {(hasSleep || hasHr) && (
          <section>
            <SectionHeader title="Sueño y pulso en reposo (7 días)" />
            <ul className="list-group">
              {[...last7].reverse().map((d) => (
                <li key={d.date} className="flex min-h-12 items-center gap-3 px-4 py-2.5 text-body">
                  <span className="t-meta w-24">
                    {capitalize(`${formatDayLabel(d.date, "weekday")} ${formatDayLabel(d.date, "short")}`)}
                  </span>
                  <span className="flex flex-1 items-center gap-1.5 text-ink-2">
                    <Moon className="size-4 text-heart" strokeWidth={1.75} aria-hidden="true" />
                    {d.sleepMinutes !== null ? (
                      <span className="num">{formatSleep(d.sleepMinutes)}</span>
                    ) : (
                      <span className="text-dim">—</span>
                    )}
                  </span>
                  <span className="flex items-center gap-1.5 text-ink-2">
                    <HeartPulse className="size-4 text-heart" strokeWidth={1.75} aria-hidden="true" />
                    {d.restingHr !== null ? (
                      <span>
                        <span className="num">{d.restingHr}</span> lpm
                      </span>
                    ) : (
                      <span className="text-dim">—</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {body.watchWorkouts.length > 0 && (
          <section>
            <SectionHeader title="Entrenos del reloj" />
            <ul className="list-group">
              {body.watchWorkouts.map((w) => (
                <li key={w.workoutId} className="flex min-h-14 flex-col justify-center gap-0.5 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="t-headline text-[15px]">{w.exerciseName ?? w.title}</span>
                    <WatchBadge />
                  </div>
                  <p className="t-meta">
                    {formatDayLabel(w.performedOn, "short")}
                    {w.durationMin !== null && (
                      <>
                        {" · "}
                        <span className="num">{formatDecimal(w.durationMin)}</span> min
                      </>
                    )}
                    {w.distanceKm ? (
                      <>
                        {" · "}
                        <span className="num">{formatDecimal(w.distanceKm)}</span> km
                      </>
                    ) : null}
                    {w.avgHeartRate ? (
                      <>
                        {" · "}FC <span className="num">{w.avgHeartRate}</span> lpm
                      </>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Google Health is turned off by the gym: no call to connect a watch then. */}
        {isHealthEnabled() && !hasSteps && !hasSleep && !hasHr && (
          <div className="card">
            <EmptyState
              compact
              icon={Watch}
              title="Conecta tu reloj"
              body="Verás tus pasos, sueño y pulso en reposo."
              action={
                <Link href="/perfil#google-health" className="btn-secondary btn-sm">
                  Perfil → Google Health
                </Link>
              }
            />
          </div>
        )}
      </div>
    </main>
  );
}
