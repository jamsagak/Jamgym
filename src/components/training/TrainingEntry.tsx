"use client";

import { History, Play } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { finishWorkoutSessionAction } from "@/app/actions";
import { useToast } from "@/components/ui/Toast";
import { clearSession, loadSession, saveSession, staleSessions, type TrainingSession } from "./player/session";
import { syncSession } from "./player/sync";

/** Today's saved guided session, read after mount (localStorage). */
function useTodaySession(date: string): TrainingSession | null {
  const [session, setSession] = useState<TrainingSession | null>(null);
  useEffect(() => setSession(loadSession(date)), [date]);
  return session;
}

/**
 * Big "Empezar entrenamiento" button (Hoy, today's card in Mi rutina). Becomes
 * "Continuar entrenamiento" while a session saved today is unfinished, even if it
 * belongs to another routine day.
 */
export function StartTrainingButton({ date, dayOfWeek, compact = false }: { date: string; dayOfWeek: number | null; compact?: boolean }) {
  const session = useTodaySession(date);
  const day = session?.dayOfWeek ?? dayOfWeek;
  if (day === null) return null;
  const label = session ? "Continuar entrenamiento" : "Empezar entrenamiento";
  return (
    <Link href={`/entrenar?dia=${day}`} className={`btn-primary w-full ${compact ? "" : "btn-lg"}`}>
      <Play className={`${compact ? "size-4" : "size-5"} fill-current`} aria-hidden="true" /> {label}
    </Link>
  );
}

/** "Entrenar este día" for the other training days in Mi rutina (logged as today). */
export function TrainThisDayButton({ date, dayOfWeek, primary = false }: { date: string; dayOfWeek: number; primary?: boolean }) {
  const session = useTodaySession(date);
  const resuming = session?.dayOfWeek === dayOfWeek;
  return (
    <Link href={`/entrenar?dia=${dayOfWeek}`} className={`${primary ? "btn-primary" : "btn-secondary"} w-full`}>
      <Play className={`size-4 ${primary ? "fill-current" : ""}`} aria-hidden="true" /> {resuming ? "Continuar entrenamiento" : "Entrenar este día"}
    </Link>
  );
}

const shortDate = (date: string) => {
  const [, m, d] = date.split("-");
  return `${Number(d)}/${Number(m)}`;
};

/** Sessions left open on previous days: finish them (keeps what was saved) or discard them. */
export function StaleSessionBanner({ date }: { date: string }) {
  const router = useRouter();
  const { show } = useToast();
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [pending, startTransition] = useTransition();
  useEffect(() => setSessions(staleSessions(date)), [date]);
  const stale = sessions[0];
  if (!stale) return null;

  const done = () => {
    clearSession(stale.date);
    setSessions((list) => list.slice(1));
  };

  const finish = () =>
    startTransition(async () => {
      if (stale.workoutId) {
        // Save what is left (the server accepts appends to yesterday's workout), then close it.
        let current: TrainingSession | null = stale;
        await syncSession(
          () => current,
          (fn) => {
            current = current && fn(current);
            if (current) saveSession(current);
          },
        );
        const result = await finishWorkoutSessionAction({ workoutId: stale.workoutId });
        if (!result.ok) {
          show({ variant: "error", title: "No se pudo terminar", description: result.error });
          return;
        }
        show({ variant: "info", title: `Entrenamiento del ${shortDate(stale.date)} terminado`, description: stale.title });
      } else {
        show({ variant: "info", title: "No había nada guardado", description: "Se descartó el entrenamiento." });
      }
      done();
      router.refresh();
    });

  return (
    <section className="card flex flex-col gap-3 border-warning/40">
      <p className="t-body flex items-start gap-2">
        <History className="mt-0.5 size-5 shrink-0 text-warning" strokeWidth={1.75} aria-hidden="true" />
        <span>
          Dejaste sin terminar el entrenamiento <span className="font-semibold text-ink">{stale.title}</span> del{" "}
          {shortDate(stale.date)}.
        </span>
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={finish} disabled={pending} className="btn-primary flex-1">
          Terminar
        </button>
        <button type="button" onClick={done} disabled={pending} className="btn-secondary flex-1">
          Descartar
        </button>
      </div>
    </section>
  );
}
