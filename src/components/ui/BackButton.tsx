"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";

/** Goes back to wherever the user came from; `fallback` when the page was opened directly. */
export function BackButton({ fallback, label = "Volver" }: { fallback: string; label?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn-icon"
      aria-label={label}
      onClick={() => {
        // In-app navigations add history entries; a page opened directly (new tab, PWA start) has none.
        if (window.history.length > 1) router.back();
        else router.push(fallback);
      }}
    >
      <ArrowLeft className="size-5" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}
