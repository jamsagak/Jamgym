import { CalendarX, Moon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TrainingPlayer } from "@/components/training/player/TrainingPlayer";
import { EmptyState } from "@/components/ui/EmptyState";
import { isoDayOfWeek } from "@/domain/dates";
import { startDayPhrase } from "@/domain/routineWeek";
import { today } from "@/server/clock";
import { getExercisePickerData } from "@/server/routines/editor";
import { getActiveRoutine } from "@/server/routines/service";
import { getNextSession, getTrainingPlan } from "@/server/training/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Entrenar" };

function parseDay(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isInteger(n) && n >= 1 && n <= 7 ? n : fallback;
}

/** Guided training mode. `?dia=<1-7>` picks the routine day; it is always logged as today. */
export default async function TrainPage({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const user = await requireUser();
  const date = today();
  const day = parseDay((await searchParams).dia, isoDayOfWeek(date));
  const [plan, picker] = await Promise.all([getTrainingPlan(user.id, day, date), getExercisePickerData(user.id)]);

  if (!plan) {
    const [routine, next] = await Promise.all([getActiveRoutine(user.id), getNextSession(user.id, date)]);
    const restToday = day === isoDayOfWeek(date);
    const body = !routine
      ? "Aún no tienes una rutina. Créala con el cuestionario y aquí verás tu entrenamiento de cada día."
      : next
        ? `Tu próxima sesión es ${startDayPhrase(next.date, date)}: ${next.title} (${next.exercises} ${next.exercises === 1 ? "ejercicio" : "ejercicios"}).`
        : "Tu rutina todavía no tiene días de entrenamiento. Agrégalos en tu rutina.";
    const nextDay = next ? isoDayOfWeek(next.date) : null;
    return (
      <main className="onb-shell fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-ink">
        <div className="w-full max-w-sm">
          <EmptyState
            icon={routine && restToday ? Moon : CalendarX}
            title={!routine ? "Todavía no hay rutina" : restToday ? "Hoy es día de descanso" : "Ese día no tiene entrenamiento"}
            titleAs="h1"
            body={routine && restToday && next ? `Recuperarte también es parte del plan. ${body}` : body}
            action={
              <>
                {!routine ? (
                  <Link href="/onboarding" className="btn-primary btn-lg w-64">
                    Crear mi rutina
                  </Link>
                ) : next && nextDay !== null ? (
                  <Link href={`/entrenar?dia=${nextDay}`} className="btn-primary btn-lg w-64">
                    Adelantar esa sesión a hoy
                  </Link>
                ) : (
                  <Link href="/rutina" className="btn-primary btn-lg w-64">
                    Ver mi rutina
                  </Link>
                )}
                {routine && next && (
                  <Link href="/rutina" className="btn-secondary w-64">
                    Ver mi rutina
                  </Link>
                )}
                <Link href="/" className="btn-ghost w-64">
                  Volver a Hoy
                </Link>
              </>
            }
          />
        </div>
      </main>
    );
  }

  return <TrainingPlayer plan={plan} picker={picker} />;
}
