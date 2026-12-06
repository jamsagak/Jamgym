"use client";

import { Bot, BotOff, Check, Clock, MailPlus, Trash2, Users } from "lucide-react";
import { useState, useTransition } from "react";
import { addInviteAction, removeInviteAction, setCoachDisabledAction } from "@/app/perfil/actions";
import { useToast } from "@/components/ui/Toast";

export interface InviteItem {
  id: string;
  email: string;
  acceptedAt: string | null;
  user: { id: string; name: string | null; coachDisabled: boolean } | null;
}

/** "Invitaciones" (admins): invite friends by Google email, see who joined, limit the coach. */
export function InvitesPanel({ invites, coachDailyLimit }: { invites: InviteItem[]; coachDailyLimit: number }) {
  const { show } = useToast();
  const [email, setEmail] = useState("");
  const [pending, startTransition] = useTransition();

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (result.ok) {
        show({ title: success, variant: "info" });
        after?.();
      } else {
        show({ title: result.error ?? "Algo salió mal.", variant: "error" });
      }
    });

  return (
    <section>
      <h2 className="section-title">
        <Users className="size-4 text-sky-300" /> Invitaciones
      </h2>
      <div className="card flex flex-col gap-3">
        <p className="text-sm text-zinc-400">
          Invita a tus amigos con su email de Google. Cada persona tiene sus propios datos. El coach permite{" "}
          {coachDailyLimit} mensajes al día por persona.
        </p>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => addInviteAction(email), "Invitación creada", () => setEmail(""));
          }}
        >
          <label htmlFor="invite-email" className="sr-only">
            Email de Google
          </label>
          <input
            id="invite-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="amigo@example.com"
            className="input min-w-0 flex-1"
          />
          <button type="submit" disabled={pending} className="btn-primary shrink-0 px-3" aria-label="Invitar">
            <MailPlus className="size-4" /> Invitar
          </button>
        </form>

        {invites.length === 0 ? (
          <p className="text-sm text-zinc-500">Todavía no has invitado a nadie.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-zinc-800">
            {invites.map((invite) => (
              <li key={invite.id} className="flex items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{invite.user?.name || invite.email}</p>
                  {invite.user?.name && <p className="truncate text-xs text-zinc-500">{invite.email}</p>}
                  <p className="flex items-center gap-1 text-xs text-zinc-400">
                    {invite.acceptedAt ? (
                      <>
                        <Check className="size-3 text-lime-300" /> Se unió el {invite.acceptedAt.slice(0, 10)}
                      </>
                    ) : (
                      <>
                        <Clock className="size-3" /> Pendiente
                      </>
                    )}
                  </p>
                </div>
                {invite.user && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      act(
                        () => setCoachDisabledAction(invite.user!.id, !invite.user!.coachDisabled),
                        invite.user!.coachDisabled ? "Coach activado" : "Coach desactivado",
                      )
                    }
                    className={`chip ${invite.user.coachDisabled ? "text-zinc-500" : "bg-lime-400/15 text-lime-200"}`}
                    title={invite.user.coachDisabled ? "Activar el coach" : "Desactivar el coach"}
                  >
                    {invite.user.coachDisabled ? <BotOff className="size-3.5" /> : <Bot className="size-3.5" />}
                    {invite.user.coachDisabled ? "Coach off" : "Coach on"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(`¿Quitar la invitación de ${invite.email}? Perderá el acceso (sus datos se conservan).`)) {
                      act(() => removeInviteAction(invite.id), "Invitación eliminada");
                    }
                  }}
                  className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-800 hover:text-red-300"
                  aria-label={`Quitar la invitación de ${invite.email}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
