"use client";

import { Download, Share, SquarePlus, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { installPlatform, promptInstall, subscribe, type InstallPlatform } from "./installStore";
import { brand } from "@/brand";

const DISMISS_KEY = "jamgym:install-dismissed-at";
const DISMISS_DAYS = 7;
/** Screens where a banner would get in the way (full-screen flows). */
const HIDDEN_ON = ["/entrenar", "/onboarding"];

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/**
 * Install banner shown on first visits: on Android/desktop Chrome it opens the native
 * install dialog; on iPhone Safari it explains Share → "Agregar a pantalla de inicio".
 * Dismissing hides it for 7 days; it never shows inside the installed app.
 */
export function InstallPrompt() {
  const pathname = usePathname();
  const [platform, setPlatform] = useState<InstallPlatform>("none");
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    setDismissed(recentlyDismissed());
    const update = () => setPlatform(installPlatform());
    update();
    return subscribe(update);
  }, []);

  if (platform === "none" || dismissed || HIDDEN_ON.some((p) => pathname.startsWith(p))) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Private mode: just hide for this visit.
    }
    setDismissed(true);
  };

  const onLogin = pathname === "/login" || pathname === "/sin-invitacion";

  return (
    <div
      role="dialog"
      aria-label={`Instalar ${brand.shortName}`}
      className={`fixed inset-x-0 z-50 mx-auto max-w-xl px-3 ${
        onLogin ? "bottom-3" : "bottom-[calc(4.5rem+env(safe-area-inset-bottom))]"
      }`}
    >
      <div className="flex items-start gap-3 rounded-2xl border border-brand-strong/40 bg-surface p-3 shadow-2xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={44} height={44} className="rounded-xl" />
        <div className="flex-1 text-sm">
          <p className="font-semibold text-ink">Instala {brand.shortName} en tu teléfono</p>
          {platform === "prompt" ? (
            <p className="text-muted">Ábrela como una app, a pantalla completa y con su ícono.</p>
          ) : (
            <p className="text-muted">
              Toca <Share className="inline size-4 align-text-bottom text-info" aria-label="Compartir" /> y luego{" "}
              <span className="whitespace-nowrap font-medium text-ink">
                <SquarePlus className="inline size-4 align-text-bottom" aria-hidden /> Agregar a inicio
              </span>
              .
            </p>
          )}
          {platform === "prompt" && (
            <button
              type="button"
              onClick={async () => {
                const accepted = await promptInstall();
                if (!accepted) dismiss();
              }}
              className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-brand px-3 py-2 text-sm font-semibold text-on-brand"
            >
              <Download className="size-4" /> Instalar app
            </button>
          )}
        </div>
        <button type="button" onClick={dismiss} aria-label="Ahora no" className="p-1 text-faint hover:text-ink-2">
          <X className="size-5" />
        </button>
      </div>
    </div>
  );
}
