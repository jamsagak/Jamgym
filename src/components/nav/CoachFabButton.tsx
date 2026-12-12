"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hidesBottomNav } from "./navVisibility";

/**
 * The floating coach button: above the tab bar (and above the install bar while it shows),
 * hidden in the coach itself and in full-screen flows.
 */
export function CoachFabButton() {
  const pathname = usePathname();
  if (pathname.startsWith("/coach") || hidesBottomNav(pathname)) return null;
  return (
    <Link
      href="/coach"
      aria-label="Abrir el coach"
      className="fixed right-4 bottom-[calc(var(--nav-h)+var(--install-h)+env(safe-area-inset-bottom)+0.75rem)] z-40 flex size-14 items-center justify-center rounded-full text-on-brand shadow-glow ring-1 ring-highlight transition duration-(--dur-fast) hover:brightness-110 active:scale-95 motion-reduce:active:scale-100"
      style={{ backgroundImage: "linear-gradient(145deg, var(--color-brand-strong), var(--color-brand-deep))" }}
    >
      <Sparkles className="size-6" strokeWidth={2} aria-hidden="true" />
    </Link>
  );
}
