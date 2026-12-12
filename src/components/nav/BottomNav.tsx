"use client";

import { CalendarDays, Dumbbell, Home, User, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hidesBottomNav } from "./navVisibility";

const TABS = [
  { href: "/", label: "Hoy", icon: Home },
  { href: "/rutina", label: "Rutina", icon: CalendarDays },
  { href: "/juntos", label: "Juntos", icon: Users },
  { href: "/ejercicios", label: "Ejercicios", icon: Dumbbell },
  { href: "/perfil", label: "Perfil", icon: User },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  if (hidesBottomNav(pathname)) return null;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/95 backdrop-blur">
      <ul className="mx-auto flex max-w-xl justify-around pb-[env(safe-area-inset-bottom)]">
        {TABS.map(({ href, label, icon: Icon }) => {
          const active =
            href === "/"
              ? pathname === "/"
              : pathname.startsWith(href) ||
                // Friends, notifications, achievements, membership and the trainer workspace are reached from Perfil.
                (href === "/perfil" &&
                  ["/amigos", "/notificaciones", "/logros", "/membresia", "/entrenador"].some((p) => pathname.startsWith(p)));
          return (
            <li key={href}>
              <Link
                href={href}
                className={`flex flex-col items-center gap-1 px-2 py-3 text-xs font-medium transition ${
                  active ? "text-accent" : "text-faint hover:text-ink-2"
                }`}
              >
                <Icon className="size-6" strokeWidth={active ? 2.5 : 2} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
