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
      className="relative flex size-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink-2 transition hover:border-line-strong hover:text-ink"
    >
      <Bell className="size-5" aria-hidden="true" />
      {unread > 0 && (
        <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-[11px] font-bold text-on-brand">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}
