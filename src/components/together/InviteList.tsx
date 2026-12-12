"use client";

import { Check, Clock, Users, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cancelTrainingInviteAction, respondTrainingInviteAction } from "@/app/juntos/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { Avatar } from "@/components/social/Avatar";
import { useFriendAction } from "@/components/social/FriendActions";
import { DUO_XP } from "@/domain/together";
import type { InviteView } from "@/server/together/invites";
import { personLabel, sessionLabel } from "./format";

export type InviteListKind = "received" | "upcoming" | "sent" | "recent";

/** One group of session invites with its actions (accept / decline / cancel). */
export function InviteList({ kind, invites, today }: { kind: InviteListKind; invites: InviteView[]; today: string }) {
  const { pending, act } = useFriendAction();
  const [confirm, setConfirm] = useState<InviteView | null>(null);

  return (
    <>
      <ul className="list-group">
        {invites.map((invite) => (
          <li key={invite.id} className="flex flex-col gap-3 px-4 py-3">
            <div className="flex min-h-11 items-center gap-3">
              <Link href={`/amigos/${invite.person.username}`} className="shrink-0" aria-hidden="true" tabIndex={-1}>
                <Avatar name={invite.person.name} username={invite.person.username} image={invite.person.image} />
              </Link>
              <div className="min-w-0 flex-1">
                <Link href={`/amigos/${invite.person.username}`} className="t-headline block truncate text-[15px] hover:underline">
                  {personLabel(invite.person)}
                </Link>
                <p className="num text-meta text-ink-2">{sessionLabel(invite.date, invite.time, today)}</p>
              </div>
              {kind === "sent" && <SentStatus invite={invite} />}
              {kind === "recent" && <RecentBadge invite={invite} />}
            </div>
            {invite.note && <p className="t-meta rounded-control bg-tint px-3 py-2 break-words text-ink-2">“{invite.note}”</p>}

            {kind === "received" && (
              <>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    className="btn-primary h-11 flex-1 px-4"
                    onClick={() => act(() => respondTrainingInviteAction(invite.id, "accept"), "¡A entrenar juntos!")}
                  >
                    <Check className="size-4" /> Aceptar
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    className="btn-secondary flex-1"
                    onClick={() => act(() => respondTrainingInviteAction(invite.id, "decline"), "Invitación rechazada")}
                  >
                    <X className="size-4" /> Rechazar
                  </button>
                </div>
                <p className="t-meta">
                  Acepta antes de registrar tu entreno para sumar el bonus de dúo. Si aceptas, cada uno verá si el otro entrenó ese día
                  (solo sí/no).
                </p>
              </>
            )}

            {kind === "upcoming" && (
              <div className="flex items-center justify-between gap-2">
                <p className="t-meta">Los dos tienen que registrar un entreno ese día, después de aceptar.</p>
                <button type="button" disabled={pending} className="btn-ghost btn-sm shrink-0" onClick={() => setConfirm(invite)}>
                  Cancelar
                </button>
              </div>
            )}

            {kind === "sent" && invite.state === "pending" && (
              <button
                type="button"
                disabled={pending}
                className="btn-ghost btn-sm -mr-2 self-end"
                onClick={() => act(() => cancelTrainingInviteAction(invite.id), "Invitación cancelada")}
              >
                Cancelar invitación
              </button>
            )}
          </li>
        ))}
      </ul>

      {confirm && (
        <BottomSheet
          title="¿Cancelar el entreno?"
          subtitle={`${sessionLabel(confirm.date, confirm.time, today)} con ${personLabel(confirm.person)}. Le avisaremos de que se cancela.`}
          onClose={() => setConfirm(null)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-secondary flex-1" onClick={() => setConfirm(null)}>
                Volver
              </button>
              <button
                type="button"
                disabled={pending}
                className="btn-danger flex-1"
                onClick={() => act(() => cancelTrainingInviteAction(confirm.id), "Entreno cancelado", () => setConfirm(null))}
              >
                Cancelar entreno
              </button>
            </div>
          }
        >
          <span />
        </BottomSheet>
      )}
    </>
  );
}

function SentStatus({ invite }: { invite: InviteView }) {
  if (invite.state === "expired") return <span className="chip shrink-0 text-muted">Caducada</span>;
  return (
    <span className="chip shrink-0 text-muted">
      <Clock className="size-3" /> Esperando
    </span>
  );
}

/** Recent sessions: "+XP" only when the viewer really got the duo bonus. */
function RecentBadge({ invite }: { invite: InviteView }) {
  if (invite.bonus === "awarded") {
    return (
      <span className="chip-reward shrink-0">
        <Users className="size-3" /> ¡Entrenaron juntos! +{DUO_XP} XP
      </span>
    );
  }
  if (invite.bonus === "none") {
    return (
      <span className="chip-success shrink-0">
        <Users className="size-3" /> Entrenaron juntos
      </span>
    );
  }
  return <span className="chip shrink-0 text-muted">Sin bonus de dúo</span>;
}
