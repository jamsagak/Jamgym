import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TrainingPlayer } from "@/components/training/player/TrainingPlayer";
import { isoDayOfWeek } from "@/domain/dates";
import { today } from "@/server/clock";
import { getExercisePickerData } from "@/server/routines/editor";
import { getTrainingPlan } from "@/server/training/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Entrenar · Jamgym" };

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
    return (
      <div className="onb-shell fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 px-6 text-center text-white">
        <CalendarDays className="size-10 text-lime-300" />
        <h1 className="text-2xl font-bold">No hay entrenamiento para ese día</h1>
        <p className="max-w-sm text-slate-400">Tu rutina no tiene ejercicios ese día. Elige otro día en tu rutina o pídele una al coach.</p>
        <div className="flex w-full max-w-sm flex-col gap-2">
          <Link href="/rutina" className="flex h-14 items-center justify-center rounded-full bg-white text-lg font-semibold text-[#0a0f1a]">
            Ver mi rutina
          </Link>
          <Link href="/" className="flex h-12 items-center justify-center text-sm font-medium text-slate-400">
            Volver a Hoy
          </Link>
        </div>
      </div>
    );
  }

  return <TrainingPlayer plan={plan} picker={picker} />;
}
