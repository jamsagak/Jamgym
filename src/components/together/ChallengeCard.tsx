"use client";

import { Check, Lock, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cancelChallengeAction, respondChallengeAction } from "@/app/juntos/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { Avatar } from "@/components/social/Avatar";
import { useFriendAction } from "@/components/social/FriendActions";
import { formatShortDate } from "@/domain/dates";
import { CHALLENGE_XP_PER_WEEK, type ChallengeProgress, type ChallengeWeek } from "@/domain/together";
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
    <article className={`card flex flex-col gap-4 ${ended ? "opacity-80" : ""}`}>
      <header className="flex items-center gap-3">
        <Link href={`/amigos/${person.username}`} className="shrink-0" aria-hidden="true" tabIndex={-1}>
          <Avatar name={person.name} username={person.username} image={person.image} />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="t-headline truncate text-[15px]">
            Reto con{" "}
            <Link href={`/amigos/${person.username}`} className="hover:underline">
              {name}
            </Link>
          </p>
          <p className="t-meta">
            <span className="num">{weeks}</span> semanas seguidas cumpliendo el plan
            {challenge.startWeek && (notStarted ? ` · empieza el lunes ${formatShortDate(challenge.startWeek)}` : ` · desde el ${formatShortDate(challenge.startWeek)}`)}
          </p>
        </div>
        {ENDED_LABEL[state] ? (
          <span className="chip shrink-0 text-muted">{ENDED_LABEL[state]}</span>
        ) : (
          <span className="chip-reward num shrink-0">+{weeks * CHALLENGE_XP_PER_WEEK} XP</span>
        )}
      </header>

      {state === "pending_in" && (
        <>
          <p className="t-body">
            {name} te reta a cumplir tu plan {weeks} semanas seguidas. Empieza el lunes después de aceptar y tu objetivo serán los días de tu
            rutina actual.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              className="btn-primary h-11 flex-1 px-4"
              onClick={() => act(() => respondChallengeAction(challenge.id, "accept"), "¡Reto aceptado! Empieza el lunes")}
            >
              <Check className="size-4" /> Aceptar
            </button>
            <button
              type="button"
              disabled={pending}
              className="btn-secondary flex-1"
              onClick={() => act(() => respondChallengeAction(challenge.id, "decline"), "Reto rechazado")}
            >
              <X className="size-4" /> Rechazar
            </button>
          </div>
          <p className="t-meta">
            Si aceptas, {name} verá si cumples cada semana y tu objetivo solo si compartes tus entrenamientos y tu rutina.
          </p>
        </>
      )}

      {state === "pending_out" && (
        <div className="flex items-center justify-between gap-2">
          <p className="t-meta">Esperando a que {name} responda.</p>
          <button
            type="button"
            disabled={pending}
            className="btn-ghost btn-sm shrink-0"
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
            <p className="t-meta flex items-center gap-2">
              <Lock className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" /> {name}: progreso privado
            </p>
          )}
          <Outcome state={state} me={me} username={person.username} name={name} />
        </>
      )}

      {state === "active" && (
        <button type="button" disabled={pending} className="btn-danger-quiet btn-sm -mr-2 self-end" onClick={() => setConfirmCancel(true)}>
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
                className="btn-danger flex-1"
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
  if (me.completed)
    return (
      <p className="chip-success self-start">
        <Check className="size-3.5" aria-hidden="true" /> ¡Reto cumplido!
      </p>
    );
  if (!me.failed) return null;
  if (state !== "finished") {
    return <p className="t-meta text-ink-2">Esta vez no salió. Puedes seguir entrenando hasta el final del reto.</p>;
  }
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="t-meta text-ink-2">Esta vez no salió. ¿Otro reto?</p>
      <CreateChallengeButton username={username} displayName={name} label="Otro reto" className="btn-secondary btn-sm shrink-0" />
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
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="truncate text-[15px] font-semibold text-ink">{label}</p>
        <p className="t-meta shrink-0">
          <span className="num">{target}</span> {target === 1 ? "día" : "días"} por semana
        </p>
      </div>
      <ol className="flex gap-1.5" aria-label={`Semanas de ${label}`}>
        {progress.weeks.map((w, i) => (
          <li key={w.weekKey} className="flex-1" title={`Semana ${i + 1}: ${WEEK_STATE_LABEL[w.state]} (${w.done}/${w.target})`}>
            <span className="sr-only">
              Semana {i + 1}: {WEEK_STATE_LABEL[w.state]} ({w.done}/{w.target})
            </span>
            <WeekSegment week={w} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** One week of the challenge as a segment of the progress bar: hit, missed, current or upcoming. */
function WeekSegment({ week }: { week: ChallengeWeek }) {
  const base = "num flex h-7 items-center justify-center rounded-control text-xs font-bold";
  switch (week.state) {
    case "hit":
      return (
        <span aria-hidden="true" className={`${base} bg-success/15 text-success`}>
          <Check className="size-4" strokeWidth={2.25} />
        </span>
      );
    case "missed":
      return (
        <span aria-hidden="true" className={`${base} bg-track text-muted`}>
          {week.done}/{week.target}
        </span>
      );
    case "current":
      return (
        <span aria-hidden="true" className={`${base} bg-brand/12 text-ink ring-1 ring-brand-strong/60 ring-inset`}>
          {week.done}/{week.target}
        </span>
      );
    default:
      return <span aria-hidden="true" className={`${base} border border-dashed border-line-strong`} />;
  }
}
