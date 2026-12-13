"use client";

import { Ban, Check, Clock, MoreHorizontal, UserMinus, UserPlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  acceptFriendRequestAction,
  blockUserAction,
  cancelFriendRequestAction,
  declineFriendRequestAction,
  removeFriendAction,
  sendFriendRequestAction,
  sendFriendRequestByInviteAction,
  unblockUserAction,
} from "@/app/amigos/actions";
import { BottomSheet, SheetAction } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";
import type { Relation } from "@/domain/privacy";

type Result = { ok: true; data?: unknown } | { ok: false; error: string };

export function useFriendAction(onChanged?: () => void) {
  const { show } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const act = (fn: () => Promise<Result>, success: string | ((data: unknown) => string), after?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (result.ok) {
        show({ title: typeof success === "string" ? success : success(result.data), variant: "info" });
        after?.();
        onChanged?.();
        router.refresh();
      } else {
        show({ title: result.error, variant: "error" });
      }
    });
  return { pending, act };
}

const SENT_MESSAGES: Record<string, string> = {
  sent: "Solicitud enviada",
  accepted: "¡Ahora son amigos!",
  already_sent: "Ya le habías enviado una solicitud",
  already_friends: "Ya son amigos",
};

/** Request / accept / cancel / remove / block buttons for a person, by relation. */
export function FriendActions({
  username,
  displayName,
  relation,
  requestId,
  compact = false,
  inviteToken,
  onChanged,
}: {
  username: string;
  displayName: string;
  relation: Relation;
  requestId: string | null;
  compact?: boolean;
  /** On a personal invite link: the request goes through the token (works when they hide from search). */
  inviteToken?: string;
  /** Called after a successful change (e.g. to refresh search results). */
  onChanged?: () => void;
}) {
  const { pending, act } = useFriendAction(onChanged);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<"remove" | "block" | null>(null);
  // Compact (lists): quiet small buttons, so a list never shows a column of red pills.
  const size = compact ? "btn-sm" : "";
  const lead = compact ? "btn-secondary" : "btn-primary";

  if (relation === "self") return null;

  const primary = (() => {
    switch (relation) {
      case "none":
        return (
          <button
            type="button"
            disabled={pending}
            className={`${lead} ${size}`}
            onClick={() =>
              act(
                () => (inviteToken ? sendFriendRequestByInviteAction(inviteToken) : sendFriendRequestAction(username)),
                (d) => SENT_MESSAGES[String(d)] ?? "Solicitud enviada",
              )
            }
          >
            <UserPlus className="size-4" /> Enviar solicitud
          </button>
        );
      case "request_sent":
        return (
          <button
            type="button"
            disabled={pending || !requestId}
            className={`btn-secondary ${size}`}
            onClick={() => requestId && act(() => cancelFriendRequestAction(requestId), "Solicitud cancelada")}
          >
            <Clock className="size-4" /> Cancelar solicitud
          </button>
        );
      case "request_received":
        return (
          <span className="flex gap-2">
            <button
              type="button"
              disabled={pending || !requestId}
              className={`${lead} ${size}`}
              onClick={() => requestId && act(() => acceptFriendRequestAction(requestId), "¡Ahora son amigos!")}
            >
              <Check className="size-4" /> Aceptar
            </button>
            <button
              type="button"
              disabled={pending || !requestId}
              className={`btn-ghost ${size}`}
              onClick={() => requestId && act(() => declineFriendRequestAction(requestId), "Solicitud rechazada")}
            >
              <X className="size-4" /> Rechazar
            </button>
          </span>
        );
      case "blocking":
        return (
          <button
            type="button"
            disabled={pending}
            className={`btn-secondary ${size}`}
            onClick={() => act(() => unblockUserAction(username), "Persona desbloqueada")}
          >
            <Ban className="size-4" /> Desbloquear
          </button>
        );
      default:
        return null;
    }
  })();

  return (
    <div className="flex items-center gap-2">
      {primary}
      {relation !== "blocking" && relation !== "blocked_by" && (
        <button
          type="button"
          onClick={() => setMenu(true)}
          aria-label={`Más opciones para ${displayName}`}
          className={`btn-icon ${compact ? "hit-44 size-9" : ""}`}
        >
          <MoreHorizontal className="size-5" strokeWidth={1.75} />
        </button>
      )}

      {menu && (
        <BottomSheet title={displayName} subtitle={`@${username}`} onClose={() => setMenu(false)}>
          <div className="flex flex-col gap-1">
            {relation === "friends" && (
              <SheetAction
                icon={<UserMinus className="size-4" />}
                label="Eliminar de amigos"
                detail="Dejarán de ver la actividad del otro."
                onClick={() => {
                  setMenu(false);
                  setConfirm("remove");
                }}
              />
            )}
            <SheetAction
              icon={<Ban className="size-4" />}
              label="Bloquear"
              detail="No podrá encontrarte, enviarte solicitudes ni ver tu perfil."
              danger
              onClick={() => {
                setMenu(false);
                setConfirm("block");
              }}
            />
          </div>
        </BottomSheet>
      )}

      {confirm && (
        <BottomSheet
          title={confirm === "remove" ? `¿Eliminar a ${displayName}?` : `¿Bloquear a ${displayName}?`}
          subtitle={
            confirm === "remove"
              ? "Podrán volver a ser amigos con una nueva solicitud."
              : "Se eliminará la amistad y cualquier solicitud pendiente. Puedes desbloquear más tarde."
          }
          onClose={() => setConfirm(null)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-neutral flex-1" onClick={() => setConfirm(null)}>
                Cancelar
              </button>
              <button
                type="button"
                disabled={pending}
                className="btn-danger flex-1"
                onClick={() =>
                  act(
                    () => (confirm === "remove" ? removeFriendAction(username) : blockUserAction(username)),
                    confirm === "remove" ? "Amigo eliminado" : "Persona bloqueada",
                    () => setConfirm(null),
                  )
                }
              >
                {confirm === "remove" ? "Eliminar" : "Bloquear"}
              </button>
            </div>
          }
        >
          <span />
        </BottomSheet>
      )}
    </div>
  );
}
