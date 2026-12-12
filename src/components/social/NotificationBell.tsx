import { Bell } from "lucide-react";
import Link from "next/link";

/** Bell with the unread count, linking to /notificaciones (header of Hoy and Perfil). */
export function NotificationBell({ unread }: { unread: number }) {
  const label = unread > 0 ? `Notificaciones: ${unread} sin leer` : "Notificaciones";
  return (
    <Link
      href="/notificaciones"
      aria-label={label}
      title={label}
      className="relative flex size-10 shrink-0 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
    >
      <Bell className="size-5" aria-hidden="true" />
      {unread > 0 && (
        <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-lime-400 px-1 text-[11px] font-bold text-zinc-950">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}
