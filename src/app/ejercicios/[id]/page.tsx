import { ArrowLeft } from "lucide-react";
import { chartColors } from "@/brand";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProgressChart, type ChartPoint } from "@/components/charts/ProgressChart";
import { ExerciseGuide } from "@/components/exercises/ExerciseGuide";
import { LogForm } from "@/components/training/LogForm";
import { RecommendationCard } from "@/components/training/RecommendationCard";
import { UndoLastButton } from "@/components/training/UndoLastButton";
import { MUSCLE_GROUP_LABELS } from "@/domain/types";
import { today } from "@/server/clock";
import { getExercise, guideOf } from "@/server/exercises/service";
import { getRecommendation } from "@/server/progression/service";
import { requireUser } from "@/server/users/currentUser";
import { getExerciseHistory } from "@/server/workouts/service";
import { WatchBadge } from "@/components/health/WatchBadge";

export const dynamic = "force-dynamic";

export default async function ExerciseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const exercise = await getExercise(user.id, id);
  if (!exercise) notFound();

  const [rec, history] = await Promise.all([getRecommendation(user.id, exercise.id), getExerciseHistory(user.id, exercise.id, 30)]);

  const chart: { points: ChartPoint[]; series: { key: string; label: string; color: string }[] } =
    history.type === "strength"
      ? {
          points: [...history.sessions].reverse().map((s) => ({ date: s.performedOn.slice(5), a: s.topWeightKg, b: s.bestE1rm })),
          series: [
            { key: "a", label: "Peso máx (kg)", color: chartColors.line },
            { key: "b", label: "1RM estimado (kg)", color: chartColors.secondary },
          ],
        }
      : {
          points: [...history.sessions].reverse().map((s) => ({ date: s.performedOn.slice(5), a: s.durationMin })),
          series: [{ key: "a", label: "Duración (min)", color: chartColors.line }],
        };

  return (
    <main className="flex flex-col gap-5">
      <header>
        <Link href="/ejercicios" className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ArrowLeft className="size-4" /> Ejercicios
        </Link>
        <h1 className="text-2xl font-bold">{exercise.name}</h1>
        <div className="mt-1 flex flex-wrap gap-2">
          <span className="chip">{MUSCLE_GROUP_LABELS[exercise.muscleGroup]}</span>
          {exercise.equipment && <span className="chip">{exercise.equipment}</span>}
          {exercise.type === "strength" && (
            <span className="chip">
              {exercise.targetSets} × {exercise.repMin}-{exercise.repMax} · +{exercise.incrementKg} kg
            </span>
          )}
        </div>
        {exercise.notes && <p className="mt-2 text-sm text-muted">{exercise.notes}</p>}
      </header>

      <ExerciseGuide name={exercise.name} guide={guideOf(exercise)} />

      <RecommendationCard rec={rec} />

      <LogForm
        exercise={{ id: exercise.id, name: exercise.name, type: exercise.type }}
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
          <h2 className="section-title">Progreso</h2>
          <div className="card">
            <ProgressChart points={chart.points} series={chart.series} />
          </div>
        </section>
      )}

      <section>
        <div className="flex items-center justify-between">
          <h2 className="section-title">Historial</h2>
          {history.sessions.length > 0 && <UndoLastButton />}
        </div>
        {history.sessions.length === 0 ? (
          <p className="card text-sm text-muted">Aún no hay registros de este ejercicio.</p>
        ) : (
          <ul className="card divide-y divide-line p-0">
            {history.type === "strength"
              ? history.sessions.map((s) => (
                  <li key={s.workoutId} className="px-4 py-3">
                    <div className="flex justify-between text-sm">
                      <span className="font-medium">{s.performedOn}</span>
                      <span className="text-muted">1RM est. {s.bestE1rm} kg</span>
                    </div>
                    <p className="mt-1 text-sm text-ink-2">
                      {s.sets.map((set) => `${set.weightKg}×${set.reps}${set.rpe ? ` @${set.rpe}` : ""}`).join(" · ")}
                    </p>
                  </li>
                ))
              : history.sessions.map((s, i) => (
                  <li key={`${s.workoutId}-${i}`} className="px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-medium">
                        {s.performedOn}
                        {s.source === "google_health" && <WatchBadge />}
                      </span>
                      {s.rpe && <span className="text-muted">RPE {s.rpe}</span>}
                    </div>
                    <p className="mt-1 text-ink-2">
                      {s.durationMin} min · {s.speedKmh} km/h · {s.inclinePct} %
                      {s.distanceKm ? ` · ${s.distanceKm} km` : ""}
                      {s.avgHeartRate ? ` · FC ${s.avgHeartRate} lpm` : ""}
                    </p>
                  </li>
                ))}
          </ul>
        )}
      </section>
    </main>
  );
}
