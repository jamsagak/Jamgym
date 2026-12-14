"use client";

import { CalendarDays, Dumbbell, Home, User, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hidesBottomNav } from "./navVisibility";

const TABS = [
  { href: "/rutina", label: "Rutina", icon: CalendarDays },
  { href: "/juntos", label: "Juntos", icon: Users },
  // Hoy sits in the middle (owner decision): the home tab is the one under the thumb.
  { href: "/", label: "Hoy", icon: Home },
  { href: "/ejercicios", label: "Ejercicios", icon: Dumbbell },
  { href: "/perfil", label: "Perfil", icon: User },
] as const;

/** Screens reached from Perfil (friends, notifications, achievements, membership, body, trainer workspace, admin). */
const PERFIL_GROUP = ["/amigos", "/notificaciones", "/logros", "/membresia", "/entrenador", "/cuerpo", "/admin"];

export function BottomNav() {
  const pathname = usePathname();
  if (hidesBottomNav(pathname)) return null;
  return (
    <nav aria-label="Navegación principal" className="fixed inset-x-0 bottom-0 z-40 bg-overlay/85 pb-[env(safe-area-inset-bottom)] shadow-nav backdrop-blur-xl">
      <ul className="mx-auto flex h-(--nav-h) max-w-xl">
        {TABS.map(({ href, label, icon: Icon }) => {
          const active =
            href === "/"
              ? pathname === "/"
              : pathname.startsWith(href) || (href === "/perfil" && PERFIL_GROUP.some((p) => pathname.startsWith(p)));
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`group flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition active:scale-95 motion-reduce:active:scale-100 ${
                  // Small label: ink when active (red only on the pill), so it stays at AA contrast.
                  active ? "text-ink" : "text-faint hover:text-ink-2"
                }`}
              >
                <span
                  className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-(--dur-base) ${
                    active
                      ? "bg-brand-tint-strong text-ink shadow-[inset_0_1px_0_var(--color-brand-edge),0_6px_16px_-8px_var(--color-brand)] ring-1 ring-brand-line ring-inset"
                      : "text-faint group-hover:text-ink-2"
                  }`}
                >
                  <Icon className="size-5" strokeWidth={active ? 2.25 : 1.75} aria-hidden="true" />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
