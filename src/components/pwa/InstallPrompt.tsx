"use client";

import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { IosInstallGuide } from "./IosInstallGuide";
import { installPlatform, promptInstall, subscribe, type InstallPlatform } from "./installStore";
import { brand } from "@/brand";

const DISMISS_KEY = "jamgym:install-dismissed-at";
const DISMISS_DAYS = 7;
/** Screens where a banner would get in the way (full-screen flows). */
const HIDDEN_ON = ["/entrenar", "/onboarding"];
/** Screens without the tab bar (the gate screens): the bar sits at the bottom edge, above the gate layer. */
const NO_TAB_BAR = ["/login", "/sin-invitacion", "/membresia-no-vigente", "/vincular"];

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/**
 * Install bar shown on every screen except full-screen flows during the first visits: on
 * Android/desktop Chrome it opens the native install dialog; on iPhone (Safari or Chrome)
 * it opens a step-by-step guide to Share → "Agregar a inicio". Dismissing hides it for 7 days; it never shows inside the
 * installed app. While shown it sets `--install-h`, which lifts the coach button and pads
 * the page (on gate screens, the sticky actions).
 */
export function InstallPrompt() {
  const pathname = usePathname();
  const [platform, setPlatform] = useState<InstallPlatform>("none");
  const [dismissed, setDismissed] = useState(true);
  const [guide, setGuide] = useState(false);

  useEffect(() => {
    setDismissed(recentlyDismissed());
    const update = () => setPlatform(installPlatform());
    update();
    return subscribe(update);
  }, []);

  const visible = platform !== "none" && !dismissed && !HIDDEN_ON.some((p) => pathname.startsWith(p));
  const noTabBar = NO_TAB_BAR.includes(pathname);

  useEffect(() => {
    if (!visible) return;
    const root = document.documentElement;
    root.style.setProperty("--install-h", "4rem");
    return () => {
      root.style.removeProperty("--install-h");
    };
  }, [visible]);

  if (!visible) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Private mode: just hide for this visit.
    }
    setDismissed(true);
  };

  return (
    <div
      // A non-modal bar, not a dialog: a labelled region screen readers can find and skip.
      role="region"
      aria-label={`Instalar ${brand.shortName}`}
      className={`fixed inset-x-3 ${
        noTabBar ? "bottom-[max(0.75rem,env(safe-area-inset-bottom))]" : "bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+0.5rem)]"
      } z-30 mx-auto flex h-14 max-w-xl items-center gap-3 rounded-card border border-hairline bg-overlay/95 px-3 shadow-card backdrop-blur-xl`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" width={32} height={32} className="size-8 shrink-0 rounded-[10px]" />
      <div className="min-w-0 flex-1">
        <p className="t-headline truncate text-[15px] leading-tight">Instalar la app</p>
        <p className="t-meta truncate max-[360px]:hidden">Pantalla completa y con su ícono</p>
      </div>
      <button
        type="button"
        onClick={async () => {
          if (platform !== "prompt") return setGuide(true);
          const accepted = await promptInstall();
          if (!accepted) dismiss();
        }}
        className="btn-secondary btn-sm shrink-0"
      >
        Instalar
      </button>
      <button type="button" onClick={dismiss} aria-label="Ahora no" className="btn-icon hit-44 size-9">
        <X className="size-5" aria-hidden="true" />
      </button>
      {guide && (platform === "ios-safari" || platform === "ios-chrome") && (
        <IosInstallGuide browser={platform === "ios-chrome" ? "chrome" : "safari"} onClose={() => setGuide(false)} />
      )}
    </div>
  );
}
