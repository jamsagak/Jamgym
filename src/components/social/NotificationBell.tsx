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
      className="btn-icon relative hover:text-ink"
    >
      <Bell className="size-5" strokeWidth={1.75} aria-hidden="true" />
      {unread > 0 && (
        <span className="num absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-on-brand">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}
