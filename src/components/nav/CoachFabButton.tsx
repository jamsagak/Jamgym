"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hidesBottomNav } from "./navVisibility";

/** The floating coach button: above the tab bar, hidden in the coach itself and in full-screen flows. */
export function CoachFabButton() {
  const pathname = usePathname();
  if (pathname.startsWith("/coach") || hidesBottomNav(pathname)) return null;
  return (
    <Link
      href="/coach"
      aria-label="Abrir el coach"
      className="fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 flex size-14 items-center justify-center rounded-full bg-brand text-on-brand shadow-lg shadow-black/40 ring-1 ring-white/10 transition hover:bg-brand-strong active:scale-95"
    >
      <Sparkles className="size-6" strokeWidth={2.25} />
    </Link>
  );
}
