"use client";

import { BellRing, X } from "lucide-react";
import { useEffect, useState } from "react";
import { pushDeviceStatusAction } from "@/app/notificaciones/actions";
import { IosInstallGuide } from "@/components/pwa/IosInstallGuide";
import { iosInstallBrowser } from "@/components/pwa/installStore";
import { useToast } from "@/components/ui/Toast";
import { currentSubscription, pushSupport, subscribePush } from "./pushClient";

const DISMISS_KEY = "jamgym:push-card-dismissed-at";
const DISMISS_DAYS = 30;

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

type CardState = "hidden" | "offer" | "ios-install";

/**
 * Hoy → "Activar recordatorios": offered while this device can receive pushes, the person has
 * not blocked them and is not subscribed yet. Permission is asked only when they tap "Activar".
 * On iPhone outside the installed app it explains that the app must be installed first.
 * Dismissing hides it for 30 days (the settings in Perfil and Notificaciones → Ajustes stay available).
 */
export function PushOptInCard({ publicKey }: { publicKey: string }) {
  const { show } = useToast();
  const [state, setState] = useState<CardState>("hidden");
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(false);

  useEffect(() => {
    if (recentlyDismissed()) return;
    let cancelled = false;
    void (async () => {
      const support = pushSupport();
      if (support === "ios-install") return !cancelled && setState("ios-install");
      if (support !== "default" && support !== "granted") return;
      const subscription = await currentSubscription().catch(() => null);
      if (subscription) {
        const status = await pushDeviceStatusAction(subscription.endpoint).catch(() => null);
        if (!status || !status.ok || status.data.subscribed) return;
      }
      if (!cancelled) setState("offer");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (state === "hidden") return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Private mode: hide for this visit only.
    }
    setState("hidden");
  };

  const activate = async () => {
    setBusy(true);
    const result = await subscribePush(publicKey);
    setBusy(false);
    if (result === "subscribed") {
      show({ title: "Recordatorios activados", description: "Puedes elegir cuáles recibir en Notificaciones → Ajustes.", variant: "info" });
      setState("hidden");
    } else if (result === "denied") {
      show({ title: "Notificaciones bloqueadas", description: "Puedes activarlas en los ajustes del navegador para este sitio.", variant: "error" });
      setState("hidden");
    } else {
      show({ title: "No se pudieron activar", description: "Inténtalo de nuevo en un momento.", variant: "error" });
    }
  };

  const ios = state === "ios-install";
  const browser = typeof window !== "undefined" ? iosInstallBrowser(window.navigator.userAgent, window.navigator.maxTouchPoints) : null;

  return (
    <section className="card flex items-start gap-3" aria-labelledby="push-optin-title">
      <span className="grid size-10 shrink-0 place-items-center rounded-control bg-brand-tint-strong text-accent-soft ring-1 ring-brand-line" aria-hidden="true">
        <BellRing className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="push-optin-title" className="t-headline text-[15px]">
          {ios ? "Instala la app para recibir recordatorios" : "Activar recordatorios"}
        </h2>
        <p className="t-meta mt-0.5">
          {ios
            ? "En iPhone, los recordatorios llegan solo a la app instalada en tu pantalla de inicio."
            : "Te avisamos los días que te toca entrenar, si tu racha está en riesgo y cuando tus amigos te invitan."}
        </p>
        <div className="mt-3 flex gap-2">
          {ios ? (
            browser && (
              <button type="button" className="btn-secondary btn-sm" onClick={() => setGuide(true)}>
                Cómo instalarla
              </button>
            )
          ) : (
            <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void activate()}>
              {busy ? "Activando…" : "Activar"}
            </button>
          )}
          <button type="button" className="btn-ghost btn-sm" onClick={dismiss}>
            Ahora no
          </button>
        </div>
      </div>
      <button type="button" onClick={dismiss} aria-label="Cerrar" className="btn-icon hit-44 -mt-1 -mr-1 size-9 shrink-0">
        <X className="size-5" aria-hidden="true" />
      </button>
      {guide && browser && <IosInstallGuide browser={browser} onClose={() => setGuide(false)} />}
    </section>
  );
}
