"use client";

import { History, Play } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { useToast } from "@/components/ui/Toast";
import { earliestLogDate } from "@/domain/logRules";
import {
  clearSession,
  loadSession,
  outboxSessions,
  removeFromOutbox,
  saveOutbox,
  saveSession,
  staleSessions,
  describeUnsaved,
  unsavedCount,
  type TrainingSession,
} from "./player/session";
import { finishStoredSession, OFFLINE_MESSAGE, OUTBOX_EVENT } from "./player/sync";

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

export const shortDate = (date: string) => {
  const [, m, d] = date.split("-");
  return `${Number(d)}/${Number(m)}`;
};

/** A session waiting on this device: left open on an earlier day, or ended and rejected on save. */
interface PendingItem {
  session: TrainingSession;
  kind: "stale" | "outbox";
}

function readPending(date: string): PendingItem[] {
  return [
    ...outboxSessions()
      .filter((s) => s.saveError)
      .map((session) => ({ session, kind: "outbox" as const })),
    ...staleSessions(date).map((session) => ({ session, kind: "stale" as const })),
  ];
}

/**
 * Sessions left open on previous days, and ended sessions whose save was rejected. "Guardar"
 * saves what is left under the session's real date and closes it; if anything fails, the
 * session stays on this device. Nothing unsaved is ever dropped without asking.
 */
export function StaleSessionBanner({ date }: { date: string }) {
  const router = useRouter();
  const { show, showAchievements } = useToast();
  const [items, setItems] = useState<PendingItem[]>([]);
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    const read = () => setItems(readPending(date));
    read();
    window.addEventListener(OUTBOX_EVENT, read);
    return () => window.removeEventListener(OUTBOX_EVENT, read);
  }, [date]);
  const item = items[0];
  if (!item) return null;
  const { session, kind } = item;
  const unsaved = describeUnsaved(unsavedCount(session));
  const tooOld = session.date < earliestLogDate(date);

  const forget = () => {
    if (kind === "outbox") removeFromOutbox(session.clientId);
    else clearSession(session.date);
    setItems((list) => list.slice(1));
  };

  const discard = () => {
    if (unsaved && !window.confirm(`Se perderán ${unsaved} sin guardar. ¿Descartar igualmente?`)) return;
    forget();
  };

  const save = () =>
    startTransition(async () => {
      const persist = kind === "outbox" ? saveOutbox : saveSession;
      const result = await finishStoredSession(session, session.closingNotes ?? "", persist);
      if (result.status === "offline") {
        show({ variant: "error", title: "Sin conexión", description: OFFLINE_MESSAGE });
        return;
      }
      if (result.status === "error") {
        if (kind === "outbox") saveOutbox({ ...(outboxSessions().find((s) => s.clientId === session.clientId) ?? session), saveError: result.error });
        show({ variant: "error", title: "No se pudo guardar", description: `${result.error} El entrenamiento sigue en este dispositivo.` });
        setItems(readPending(date));
        return;
      }
      show(
        result.workoutId
          ? { variant: "info", title: `Entrenamiento del ${shortDate(session.date)} guardado`, description: session.title }
          : { variant: "info", title: "No había nada que guardar", description: "Se cerró el entrenamiento." },
      );
      showAchievements(result.unlocked);
      forget();
      router.refresh();
    });

  return (
    <section className="card flex flex-col gap-3 border-warning/40">
      <p className="t-body flex items-start gap-2">
        <History className="mt-0.5 size-5 shrink-0 text-warning" strokeWidth={1.75} aria-hidden="true" />
        <span>
          {kind === "outbox" ? "No pudimos guardar" : "Dejaste sin terminar"} el entrenamiento{" "}
          <span className="font-semibold text-ink">{session.title}</span> del {shortDate(session.date)}.
          {unsaved && <> Quedan {unsaved} sin guardar.</>}
          {kind === "outbox" && session.saveError && <span className="mt-1 block t-meta">{session.saveError}</span>}
          {tooOld && !!unsaved && (
            <span className="mt-1 block t-meta">Pasaron más de 7 días: ya no se puede guardar en su fecha.</span>
          )}
        </span>
      </p>
      <div className="flex gap-2">
        {!(tooOld && unsaved) && (
          <button type="button" onClick={save} disabled={pending} className="btn-primary flex-1">
            {pending ? "Guardando…" : kind === "outbox" ? "Reintentar" : unsaved ? `Guardar del ${shortDate(session.date)}` : "Terminar"}
          </button>
        )}
        <button type="button" onClick={discard} disabled={pending} className="btn-secondary flex-1">
          Descartar
        </button>
      </div>
    </section>
  );
}
