"use client";

import { Sun, WifiOff, X } from "lucide-react";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { AccessPass } from "@/server/tnt/membership";
import { clearAccessPass, loadAccessPass, saveAccessPass, type StoredAccessPass } from "./accessStore";

/** Same SVG options as the offline page reads back: error correction M, 4-module quiet zone, pure black on white. */
async function renderQr(payload: string): Promise<string> {
  return QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "M", margin: 4, color: { dark: "#000000", light: "#ffffff" } });
}

/** Keeps the screen on while the QR is open (where the browser supports it). */
function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<Sentinel> } };
    if (!nav.wakeLock) return;
    let sentinel: Sentinel | null = null;
    let cancelled = false;
    const request = () => {
      nav.wakeLock
        ?.request("screen")
        .then((s) => {
          if (cancelled) void s.release();
          else sentinel = s;
        })
        .catch(() => undefined);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") request();
    };
    request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release().catch(() => undefined);
    };
  }, []);
}

const TONE: Record<string, string> = {
  success: "bg-green-100 text-green-900",
  warning: "bg-amber-100 text-amber-900",
  danger: "bg-rose-100 text-rose-900",
  neutral: "bg-neutral-100 text-neutral-800",
};

/**
 * Full-screen access QR: white background, large QR generated on the device from
 * TNT's payload, the member code as text, the member's name (no photo) and the status
 * TNT reports (information only). Offline it shows the copy saved on this device.
 */
export function AccessQr({ pass, userId }: { pass: AccessPass; userId: string }) {
  const [view, setView] = useState<StoredAccessPass | null>(null);
  const [offline, setOffline] = useState(false);
  const [ready, setReady] = useState(false);
  useWakeLock();

  useEffect(() => {
    let cancelled = false;
    if (pass.state === "ok") {
      void renderQr(pass.qrPayload).then((svg) => {
        if (cancelled) return;
        const stored: StoredAccessPass = {
          userId: pass.userId,
          memberName: pass.memberName,
          memberCode: pass.memberCode,
          statusLabel: pass.status.label,
          svg,
          savedAt: new Date().toISOString(),
        };
        saveAccessPass(stored);
        setView(stored);
        setOffline(false);
        setReady(true);
      });
    } else if (pass.state === "unavailable") {
      // TNT is down: the copy saved on this device (if any) still opens the door.
      setView(loadAccessPass(userId));
      setOffline(true);
      setReady(true);
    } else {
      // Unlinked, no longer a member, or the integration is off: forget the device copy.
      clearAccessPass();
      setView(null);
      setReady(true);
    }
    return () => {
      cancelled = true;
    };
  }, [pass, userId]);

  const status = pass.state === "ok" ? pass.status : pass.state === "unavailable" ? pass.lastKnownStatus : null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center overflow-y-auto bg-white px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-8 text-black">
      <div className="flex w-full max-w-sm items-center justify-between">
        <p className="text-sm font-semibold tracking-wide text-neutral-600 uppercase">Acceso</p>
        <Link href="/" aria-label="Cerrar" className="flex size-11 items-center justify-center rounded-full text-neutral-700 hover:bg-neutral-100">
          <X className="size-6" />
        </Link>
      </div>

      {!ready ? (
        <div role="status" className="mt-24 size-64 animate-pulse rounded-2xl bg-neutral-100">
          <span className="sr-only">Generando QR…</span>
        </div>
      ) : view ? (
        <div className="mt-4 flex w-full max-w-sm flex-col items-center gap-4">
          <p className="text-center text-2xl font-bold">{view.memberName}</p>
          {/* Data URL image: the SVG never runs as markup in the page. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(view.svg)}`}
            alt={`Código QR de acceso de ${view.memberName}`}
            className="aspect-square w-full max-w-[22rem] [image-rendering:pixelated]"
          />
          <p className="font-mono text-3xl font-bold tracking-widest">{view.memberCode}</p>
          {status && (
            <p className={`rounded-full px-3 py-1 text-sm font-medium ${TONE[status.tone] ?? TONE.neutral}`}>
              Membresía: {status.label} <span className="font-normal opacity-70">(según TNT)</span>
            </p>
          )}
          {offline && (
            <p className="flex items-center gap-1.5 text-center text-sm text-neutral-600">
              <WifiOff className="size-4 shrink-0" /> Sin conexión con TNT: es el QR guardado en este teléfono.
            </p>
          )}
          <p className="flex items-center gap-1.5 text-center text-sm text-neutral-600">
            <Sun className="size-4 shrink-0" /> Sube el brillo de la pantalla para que el lector lo lea a la primera.
          </p>
        </div>
      ) : (
        <div className="mt-16 flex max-w-sm flex-col items-center gap-4 text-center">
          <p className="text-xl font-bold">
            {pass.state === "unlinked"
              ? "Vincula tu membresía para ver tu QR"
              : pass.state === "not_found"
                ? "No encontramos tu membresía"
                : pass.state === "disabled"
                  ? "El acceso con QR todavía no está disponible"
                  : "No podemos mostrar tu QR ahora"}
          </p>
          <p className="text-sm text-neutral-600">
            {pass.state === "unlinked"
              ? "Conecta tu cuenta con tu membresía de TNT y tendrás tu QR aquí, también sin conexión."
              : pass.state === "not_found"
                ? "Acércate a recepción para revisar tu membresía."
                : pass.state === "disabled"
                  ? "Cuando el gimnasio active la conexión con TNT, tu QR aparecerá aquí."
                  : "TNT no responde y este teléfono no tiene un QR guardado. Inténtalo en unos minutos o acércate a recepción."}
          </p>
          {pass.state === "unlinked" && (
            <Link href="/vincular" className="rounded-xl bg-black px-5 py-3 font-semibold text-white">
              Vincular membresía
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
