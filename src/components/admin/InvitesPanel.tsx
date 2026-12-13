"use client";

import { Bot, BotOff, Check, Clock, MailPlus, Trash2 } from "lucide-react";
import { formatDayLabel } from "@/domain/dates";
import { useState, useTransition } from "react";
import { addInviteAction, removeInviteAction, setCoachDisabledAction } from "@/app/perfil/actions";
import { useToast } from "@/components/ui/Toast";

export interface InviteItem {
  id: string;
  email: string;
  acceptedAt: string | null;
  user: { id: string; name: string | null; coachDisabled: boolean } | null;
}

/** Someone who signed in without an invitation (through TNT, or as a trainer). */
export interface UninvitedItem {
  id: string;
  label: string;
  email: string | null;
  via: "tnt_link" | "trainer" | "tnt";
  coachDisabled: boolean;
}

const VIA_LABEL: Record<UninvitedItem["via"], string> = {
  tnt_link: "Socio vinculado de TNT",
  trainer: "Entrenador",
  tnt: "Entró con su email de TNT",
};

/**
 * "Invitaciones" (admins): invite friends by Google email, see who joined, limit the coach
 * (also for people who got in through TNT without an invitation).
 */
export function InvitesPanel({
  invites,
  uninvited = [],
  coachDailyLimit,
}: {
  invites: InviteItem[];
  uninvited?: UninvitedItem[];
  coachDailyLimit: number;
}) {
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

  const coachToggle = (userId: string, coachDisabled: boolean) => (
    <button
      type="button"
      disabled={pending}
      onClick={() => act(() => setCoachDisabledAction(userId, !coachDisabled), coachDisabled ? "Coach activado" : "Coach desactivado")}
      className={`hit-44 ${coachDisabled ? "chip text-muted" : "chip-success"}`}
      title={coachDisabled ? "Activar el coach" : "Desactivar el coach"}
    >
      {coachDisabled ? <BotOff className="size-3.5" /> : <Bot className="size-3.5" />}
      {coachDisabled ? "Coach inactivo" : "Coach activo"}
    </button>
  );

  return (
    <section>
      <h3 className="t-label mb-3">Invitaciones</h3>
      <div className="card flex flex-col gap-3">
        <p className="t-meta">
          Invita a tus amigos con su email de Google. Cada persona tiene sus propios datos. El coach está
          apagado por defecto: toca el botón del coach de cada persona para activárselo ({coachDailyLimit} mensajes al
          día).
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
          <button type="submit" disabled={pending} className="btn-secondary h-12 shrink-0" aria-label="Invitar">
            <MailPlus className="size-4" /> Invitar
          </button>
        </form>

        {invites.length === 0 ? (
          <p className="t-meta">Todavía no has invitado a nadie.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-hairline">
            {invites.map((invite) => (
              <li key={invite.id} className="flex items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium text-ink">{invite.user?.name || invite.email}</p>
                  {invite.user?.name && <p className="t-meta truncate">{invite.email}</p>}
                  <p className="t-meta flex items-center gap-1">
                    {invite.acceptedAt ? (
                      <>
                        <Check className="size-3 text-success" /> Se unió el {formatDayLabel(invite.acceptedAt.slice(0, 10), "short")}
                      </>
                    ) : (
                      <>
                        <Clock className="size-3" /> Pendiente
                      </>
                    )}
                  </p>
                </div>
                {invite.user && coachToggle(invite.user.id, invite.user.coachDisabled)}
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(`¿Quitar la invitación de ${invite.email}? Perderá el acceso (sus datos se conservan).`)) {
                      act(() => removeInviteAction(invite.id), "Invitación eliminada");
                    }
                  }}
                  className="btn-icon hit-44 size-9 hover:text-danger"
                  aria-label={`Quitar la invitación de ${invite.email}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {uninvited.length > 0 && (
          <>
            <h4 className="t-eyebrow mt-2">Sin invitación</h4>
            <p className="t-meta">Entraron por TNT o como entrenadores. También puedes limitar su coach.</p>
            <ul className="flex flex-col divide-y divide-hairline">
              {uninvited.map((person) => (
                <li key={person.id} className="flex items-center gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium text-ink">{person.label}</p>
                    {person.email && person.email !== person.label && <p className="t-meta truncate">{person.email}</p>}
                    <p className="t-meta">{VIA_LABEL[person.via]}</p>
                  </div>
                  {coachToggle(person.id, person.coachDisabled)}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
