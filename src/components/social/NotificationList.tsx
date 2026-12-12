"use client";

import { CheckCheck, CopyPlus, UserCheck, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/app/amigos/actions";
import { useToast } from "@/components/ui/Toast";
import { Avatar } from "./Avatar";

export interface NotificationItem {
  id: string;
  type: "friend_request" | "friend_accepted" | "routine_copied";
  read: boolean;
  text: string;
  href: string;
  dateLabel: string;
  actor: { username: string | null; name: string | null; image: string | null } | null;
}

const ICONS = { friend_request: UserPlus, friend_accepted: UserCheck, routine_copied: CopyPlus } as const;

/** /notificaciones: tap to open (marks it read), or "Marcar todas como leídas". */
export function NotificationList({ items }: { items: NotificationItem[] }) {
  const { show } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const unread = items.filter((n) => !n.read).length;

  const markAll = () =>
    startTransition(async () => {
      const result = await markAllNotificationsReadAction();
      if (result.ok) router.refresh();
      else show({ title: result.error, variant: "error" });
    });

  if (!items.length) {
    return <p className="card text-sm text-zinc-400">No tienes notificaciones. Aquí verás tus solicitudes de amistad y novedades de tus amigos.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {unread > 0 && (
        <button type="button" onClick={markAll} disabled={pending} className="btn-secondary self-end px-3 py-2 text-sm">
          <CheckCheck className="size-4" /> Marcar todas como leídas
        </button>
      )}
      <ul className="card flex flex-col divide-y divide-zinc-800 p-0">
        {items.map((n) => {
          const Icon = ICONS[n.type];
          return (
            <li key={n.id}>
              <Link
                href={n.href}
                onClick={() => {
                  if (!n.read) void markNotificationReadAction(n.id);
                }}
                className={`flex items-start gap-3 px-4 py-3 transition hover:bg-zinc-800/40 ${n.read ? "" : "bg-lime-400/5"}`}
              >
                <span className="relative">
                  <Avatar name={n.actor?.name ?? null} username={n.actor?.username ?? "?"} image={n.actor?.image ?? null} />
                  <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full border border-zinc-900 bg-zinc-800">
                    <Icon className="size-3 text-lime-300" aria-hidden="true" />
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${n.read ? "text-zinc-300" : "font-medium text-zinc-100"}`}>{n.text}</span>
                  <span className="block text-xs text-zinc-500">{n.dateLabel}</span>
                </span>
                {!n.read && <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-lime-400" aria-label="Sin leer" />}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
