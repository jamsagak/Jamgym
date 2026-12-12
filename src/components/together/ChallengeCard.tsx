"use client";

import { Check, Flag, Lock, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cancelChallengeAction, respondChallengeAction } from "@/app/juntos/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { Avatar } from "@/components/social/Avatar";
import { useFriendAction } from "@/components/social/FriendActions";
import { formatShortDate } from "@/domain/dates";
import type { ChallengeProgress, ChallengeWeek } from "@/domain/together";
import type { ChallengeView } from "@/server/together/challenges";
import { CreateChallengeButton } from "./CreateChallengeButton";
import { personLabel } from "./format";

const ENDED_LABEL: Partial<Record<ChallengeView["state"], string>> = {
  cancelled: "Cancelado",
  declined: "No aceptado",
  expired: "Caducó sin respuesta",
};

/** One consistency challenge: weekly dots for both sides, plus accept / decline / cancel. */
export function ChallengeCard({ challenge }: { challenge: ChallengeView }) {
  const { pending, act } = useFriendAction();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const { person, weeks, state, me, them } = challenge;
  const name = personLabel(person);
  const ended = state === "finished" || state === "cancelled" || state === "declined" || state === "expired";
  const notStarted = me?.weeks.every((w) => w.state === "upcoming") ?? false;

  return (
    <article className={`card flex flex-col gap-3 ${ended ? "opacity-80" : ""}`}>
      <header className="flex items-center gap-3">
        <Link href={`/amigos/${person.username}`} className="shrink-0" aria-hidden="true" tabIndex={-1}>
          <Avatar name={person.name} username={person.username} image={person.image} size="sm" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            <Flag className="mr-1 inline size-3.5 text-accent" aria-hidden="true" />
            Reto con{" "}
            <Link href={`/amigos/${person.username}`} className="hover:underline">
              {name}
            </Link>
          </p>
          <p className="text-xs text-muted">
            {weeks} semanas seguidas cumpliendo el plan
            {challenge.startWeek && (notStarted ? ` · empieza el lunes ${formatShortDate(challenge.startWeek)}` : ` · desde el ${formatShortDate(challenge.startWeek)}`)}
          </p>
        </div>
        {ENDED_LABEL[state] && <span className="chip shrink-0 text-faint">{ENDED_LABEL[state]}</span>}
      </header>

      {state === "pending_in" && (
        <>
          <p className="text-sm text-ink-2">
            {name} te reta a cumplir tu plan {weeks} semanas seguidas. Empieza el lunes después de aceptar y tu objetivo serán los días de tu
            rutina actual.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              className="btn-primary flex-1 px-3 py-2 text-sm"
              onClick={() => act(() => respondChallengeAction(challenge.id, "accept"), "¡Reto aceptado! Empieza el lunes")}
            >
              <Check className="size-4" /> Aceptar
            </button>
            <button
              type="button"
              disabled={pending}
              className="btn-secondary flex-1 px-3 py-2 text-sm"
              onClick={() => act(() => respondChallengeAction(challenge.id, "decline"), "Reto rechazado")}
            >
              <X className="size-4" /> Rechazar
            </button>
          </div>
          <p className="text-xs text-muted">
            Si aceptas, {name} verá si cumples cada semana y tu objetivo solo si compartes tus entrenamientos y tu rutina.
          </p>
        </>
      )}

      {state === "pending_out" && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted">Esperando a que {name} responda.</p>
          <button
            type="button"
            disabled={pending}
            className="btn-secondary shrink-0 px-3 py-1.5 text-sm"
            onClick={() => act(() => cancelChallengeAction(challenge.id), "Reto cancelado")}
          >
            Cancelar
          </button>
        </div>
      )}

      {(state === "active" || state === "finished") && (
        <>
          {me && <ProgressRow label="Tú" progress={me} />}
          {them ? (
            <ProgressRow label={name} progress={them} />
          ) : (
            <p className="flex items-center gap-2 text-xs text-muted">
              <Lock className="size-3.5 shrink-0 text-faint" aria-hidden="true" /> {name}: progreso privado
            </p>
          )}
          <Outcome state={state} me={me} username={person.username} name={name} />
        </>
      )}

      {state === "active" && (
        <button type="button" disabled={pending} className="btn-secondary self-end px-3 py-1.5 text-sm" onClick={() => setConfirmCancel(true)}>
          Cancelar reto
        </button>
      )}

      {confirmCancel && (
        <BottomSheet
          title="¿Cancelar el reto?"
          subtitle={`El reto con ${name} terminará sin logro para ninguno de los dos.`}
          onClose={() => setConfirmCancel(false)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={() => setConfirmCancel(false)}>
                Volver
              </button>
              <button
                type="button"
                disabled={pending}
                className="btn-primary flex-1 bg-danger text-canvas hover:bg-danger/85"
                onClick={() => act(() => cancelChallengeAction(challenge.id), "Reto cancelado", () => setConfirmCancel(false))}
              >
                Cancelar reto
              </button>
            </div>
          }
        >
          <span />
        </BottomSheet>
      )}
    </article>
  );
}

/** The viewer's own result. Never says "fallido": a missed week is an invitation to try again. */
function Outcome({ state, me, username, name }: { state: ChallengeView["state"]; me: ChallengeProgress | null; username: string; name: string }) {
  if (!me) return null;
  if (me.completed) return <p className="text-sm font-medium text-success">¡Reto cumplido!</p>;
  if (!me.failed) return null;
  if (state !== "finished") {
    return <p className="text-sm text-ink-2">Esta vez no salió. Puedes seguir entrenando hasta el final del reto.</p>;
  }
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm text-ink-2">Esta vez no salió. ¿Otro reto?</p>
      <CreateChallengeButton username={username} displayName={name} label="Otro reto" className="btn-secondary shrink-0 px-3 py-1.5 text-sm" />
    </div>
  );
}

const WEEK_STATE_LABEL: Record<ChallengeWeek["state"], string> = {
  hit: "cumplida",
  missed: "no cumplida",
  current: "en curso",
  upcoming: "por empezar",
};

function ProgressRow({ label, progress }: { label: string; progress: ChallengeProgress }) {
  const target = progress.weeks[0]?.target ?? 0;
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{label}</p>
        <p className="text-xs text-faint">
          {target} {target === 1 ? "día" : "días"} por semana
        </p>
      </div>
      <ol className="flex shrink-0 gap-1.5" aria-label={`Semanas de ${label}`}>
        {progress.weeks.map((w, i) => (
          <li key={w.weekKey} title={`Semana ${i + 1}: ${WEEK_STATE_LABEL[w.state]} (${w.done}/${w.target})`}>
            <span className="sr-only">
              Semana {i + 1}: {WEEK_STATE_LABEL[w.state]} ({w.done}/{w.target})
            </span>
            <WeekDot week={w} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function WeekDot({ week }: { week: ChallengeWeek }) {
  const base = "flex size-7 items-center justify-center rounded-full text-[10px] font-bold";
  switch (week.state) {
    case "hit":
      return (
        <span aria-hidden="true" className={`${base} bg-success text-canvas`}>
          <Check className="size-4" />
        </span>
      );
    case "missed":
      return (
        <span aria-hidden="true" className={`${base} bg-raised text-faint`}>
          {week.done}/{week.target}
        </span>
      );
    case "current":
      return (
        <span aria-hidden="true" className={`${base} num border-2 border-brand-strong text-ink`}>
          {week.done}/{week.target}
        </span>
      );
    default:
      return <span aria-hidden="true" className={`${base} border border-dashed border-line-strong`} />;
  }
}
