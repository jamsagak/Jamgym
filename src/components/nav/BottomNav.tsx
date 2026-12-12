"use client";

import { CalendarDays, Dumbbell, Home, MessageCircle, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Hoy", icon: Home },
  { href: "/rutina", label: "Rutina", icon: CalendarDays },
  { href: "/coach", label: "Coach", icon: MessageCircle },
  { href: "/ejercicios", label: "Ejercicios", icon: Dumbbell },
  { href: "/perfil", label: "Perfil", icon: User },
] as const;

export function BottomNav() {
  const pathname = usePathname();
  // Login and the full-screen flows (onboarding, guided training, routine editor) have no tab bar.
  if (
    pathname === "/login" ||
    pathname.startsWith("/onboarding") ||
    pathname.startsWith("/entrenar") ||
    pathname.startsWith("/rutina/editar")
  ) {
    return null;
  }
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur">
      <ul className="mx-auto flex max-w-xl justify-around pb-[env(safe-area-inset-bottom)]">
        {TABS.map(({ href, label, icon: Icon }) => {
          const active =
            href === "/"
              ? pathname === "/"
              : pathname.startsWith(href) ||
                // Friends, notifications and achievements are reached from Perfil.
                (href === "/perfil" && ["/amigos", "/notificaciones", "/logros"].some((p) => pathname.startsWith(p)));
          return (
            <li key={href}>
              <Link
                href={href}
                className={`flex flex-col items-center gap-1 px-2 py-3 text-xs font-medium transition ${
                  active ? "text-lime-300" : "text-zinc-500 hover:text-zinc-300"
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
