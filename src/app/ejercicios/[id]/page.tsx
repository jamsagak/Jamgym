import { History, Pencil } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { isCoachEnabled } from "@/ai/coach";
import { chartColors } from "@/brand";
import { notFound } from "next/navigation";
import { ProgressChart, type ChartPoint } from "@/components/charts/ProgressChart";
import { ExerciseGuide } from "@/components/exercises/ExerciseGuide";
import { LogForm } from "@/components/training/LogForm";
import { RecommendationCard } from "@/components/training/RecommendationCard";
import { UndoLastButton } from "@/components/training/UndoLastButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { cardioTypeOf, formatCardioSession, tracksSpeedAndIncline } from "@/domain/cardio";
import { formatDayLabel } from "@/domain/dates";
import { exerciseNoteForDisplay, isLoadlessExercise, isTimedExercise, repUnit } from "@/domain/exerciseMetrics";
import { effectiveCategory } from "@/domain/exerciseCategories";
import { today } from "@/server/clock";
import { listCategories } from "@/server/exercises/categories";
import { displayMediaOf } from "@/server/exercises/media";
import { getExercise, guideOf } from "@/server/exercises/service";
import { getRecommendation } from "@/server/progression/service";
import { findRoutineExercise } from "@/server/routines/service";
import { formatDecimal } from "@/lib/formatNumber";
import { requireUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";
import { getExerciseHistory } from "@/server/workouts/service";
import { WatchBadge } from "@/components/health/WatchBadge";

export const dynamic = "force-dynamic";

/** "40×8", "17,5×8", "30 s" or "12 reps" (bodyweight sets never show "0×"). */
function formatSet(weightKg: number, reps: number, timed: boolean): string {
  const count = timed ? `${reps} s` : `${reps}`;
  return weightKg > 0 ? `${formatDecimal(weightKg)}×${count}` : timed ? count : `${reps} ${repUnit(false)}`;
}

/** The exercise name as the page title (CC-15). */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const user = await requireUser();
  const exercise = await getExercise(user.id, id);
  return { title: exercise?.name ?? "Ejercicio" };
}

export default async function ExerciseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const exercise = await getExercise(user.id, id);
  if (!exercise) notFound();

  const timed = isTimedExercise(exercise);
  const tracksSpeed = exercise.type === "cardio" && tracksSpeedAndIncline(cardioTypeOf(exercise));
  // Prescribe like the player and the routine: the routine's sets and range, on the day it is trained.
  const place = await findRoutineExercise(user.id, exercise.id);
  const [rec, history, media, categories] = await Promise.all([
    getRecommendation(user.id, exercise.id, place ? { sets: place.sets, repMin: place.repMin, repMax: place.repMax } : {}, {
      date: place?.date,
    }),
    getExerciseHistory(user.id, exercise.id, 30),
    displayMediaOf(exercise),
    listCategories({ includeArchived: true }),
  ]);
  const category = effectiveCategory(exercise, categories);
  const canEdit = user.isAdmin && exercise.ownerUserId === null;
  const range = place ?? { sets: exercise.targetSets, repMin: exercise.repMin, repMax: exercise.repMax };

  const chart: { points: ChartPoint[]; series: { key: string; label: string; color: string }[] } =
    history.type === "strength"
      ? {
          points: [...history.sessions].reverse().map((s) => ({ date: formatDayLabel(s.performedOn, "short"), a: s.topWeightKg, b: s.bestE1rm })),
          series: [
            { key: "a", label: "Peso máx (kg)", color: chartColors.line },
            { key: "b", label: "1RM estimado (kg)", color: chartColors.secondary },
          ],
        }
      : {
          points: [...history.sessions].reverse().map((s) => ({ date: formatDayLabel(s.performedOn, "short"), a: s.durationMin })),
          series: [{ key: "a", label: "Duración (min)", color: chartColors.line }],
        };

  return (
    <main>
      <PageHeader
        title={exercise.name}
        back={{ fallback: "/ejercicios", label: "Volver a Ejercicios" }}
        subtitle={exerciseNoteForDisplay(exercise.notes) ?? undefined}
        action={
          canEdit ? (
            <Link href={`/admin/ejercicios/${exercise.id}`} className="btn-icon hover:text-ink" aria-label="Editar ejercicio" title="Editar ejercicio">
              <Pencil className="size-5" aria-hidden="true" />
            </Link>
          ) : undefined
        }
      />
      <div className="-mt-3 mb-8 flex flex-wrap gap-2">
        {category && <span className="chip">{category.name}</span>}
        {exercise.equipment && <span className="chip">{exercise.equipment}</span>}
        {exercise.type === "strength" && (
          <span className="chip">
            <span className="num">
              {range.sets} × {range.repMin}–{range.repMax}
            </span>{" "}
            {repUnit(timed)}
            {/* Loadless: the equipment chip already says "Peso corporal", so no load part here. */}
            {!isLoadlessExercise(exercise) && (
              <>
                {" "}
                · +<span className="num">{formatDecimal(exercise.incrementKg)}</span> kg
              </>
            )}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-8">
      <ExerciseGuide name={exercise.name} guide={guideOf(exercise)} media={media} coachOn={isCoachEnabled() && coachEntitled(user)} />

      <RecommendationCard
        rec={rec}
        context={
          place
            ? `Según tu rutina: ${place.dayName.toLowerCase()}${place.date === today() ? " (hoy)" : ""}`
            : "No está en tu rutina: sugerencia general"
        }
      />

      <LogForm
        exercise={{ id: exercise.id, name: exercise.name, type: exercise.type, timed, tracksSpeed }}
        today={today()}
        strengthDefaults={
          rec.type === "strength"
            ? {
                sets: rec.recommendation.sets,
                weightKg: rec.recommendation.weightKg,
                reps: rec.recommendation.targetReps,
              }
            : undefined
        }
        cardioDefaults={
          rec.type === "cardio"
            ? {
                durationMin: rec.recommendation.durationMin,
                speedKmh: rec.recommendation.speedKmh,
                inclinePct: rec.recommendation.inclinePct,
              }
            : undefined
        }
      />

      {chart.points.length >= 2 && (
        <section>
          <SectionHeader title="Progreso" />
          <div className="card">
            <ProgressChart points={chart.points} series={chart.series} />
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="t-label font-sans">Historial</h2>
          {history.sessions.length > 0 && <UndoLastButton />}
        </div>
        {history.sessions.length === 0 ? (
          <div className="card">
            <EmptyState compact icon={History} title="Sin registros" body="Aún no hay registros de este ejercicio." />
          </div>
        ) : (
          <ul className="list-group">
            {history.type === "strength"
              ? history.sessions.map((s) => (
                  <li key={s.workoutId} className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="t-headline text-[15px]">{formatDayLabel(s.performedOn, "short")}</span>
                      <span className="t-meta">
                        1RM est. <span className="num">{formatDecimal(s.bestE1rm)}</span> kg
                      </span>
                    </div>
                    <p className="num mt-1 text-sm text-ink-2">
                      {s.sets.map((set) => `${formatSet(set.weightKg, set.reps, timed)}${set.rpe ? ` @${set.rpe}` : ""}`).join(" · ")}
                    </p>
                  </li>
                ))
              : history.sessions.map((s, i) => (
                  <li key={`${s.workoutId}-${i}`} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="t-headline flex items-center gap-2 text-[15px]">
                        {formatDayLabel(s.performedOn, "short")}
                        {s.source === "google_health" && <WatchBadge />}
                      </span>
                      {s.rpe && (
                        <span className="t-meta">
                          RPE <span className="num">{s.rpe}</span>
                        </span>
                      )}
                    </div>
                    <p className="num mt-1 text-sm text-ink-2">
                      {formatCardioSession(s, tracksSpeed)}
                      {s.distanceKm ? ` · ${formatDecimal(s.distanceKm)} km` : ""}
                      {s.avgHeartRate ? ` · FC ${s.avgHeartRate} lpm` : ""}
                    </p>
                  </li>
                ))}
          </ul>
        )}
      </section>
      </div>
    </main>
  );
}
