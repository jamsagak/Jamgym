"use client";

import { QrCode, RefreshCw, Sun, WifiOff, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import type { AccessPass } from "@/server/tnt/membership";
import { clearAccessPass, loadAccessPass, saveAccessPass, type StoredAccessPass } from "./accessStore";
import { AccessResultOverlay, useAccessEventWatch, type WelcomeInfo } from "./AccessWelcome";
import { renderBrandedQrSvg } from "./brandedQr";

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
  success: "chip-success",
  warning: "chip bg-warning/12 text-warning",
  danger: "chip bg-danger/12 text-danger",
  neutral: "chip",
};

/** What /acceso shows until (or instead of) TNT's answer. */
const UNAVAILABLE: AccessPass = { state: "unavailable", lastKnownStatus: null };

/**
 * Asks the server for TNT's fresh pass (/api/tnt/access-pass). Not signed in or blocked:
 * null, and the page is refreshed so the gate sends the person where they belong.
 * Network or server failure: "unavailable" (the device copy keeps showing).
 */
async function fetchFreshPass(signal: AbortSignal): Promise<AccessPass | null> {
  try {
    const response = await fetch("/api/tnt/access-pass", { cache: "no-store", signal });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) return UNAVAILABLE;
    return (await response.json()) as AccessPass;
  } catch (error) {
    if (signal.aborted) throw error;
    return UNAVAILABLE;
  }
}

/**
 * Full-screen access QR: dark screen with the QR on a pure white plate (scanner contrast),
 * a large branded QR (see brandedQr.ts) generated
 * on the device from TNT's payload, the member code as text, the member's name (no photo) and the status
 * TNT reports (information only).
 *
 * The QR saved on this device shows at once; every open then asks TNT in the background
 * and swaps in the fresh pass (or forgets the copy when TNT says the person is unlinked or
 * no longer a member), so a slow or hanging TNT never keeps the member waiting at the door.
 * Offline it keeps the device copy and asks again when the connection comes back.
 *
 * While the QR is on screen it watches for the door scan (useAccessEventWatch) and shows
 * the welcome or the denial full screen. Without that TNT route nothing changes here.
 */
export function AccessQr({ userId, welcome }: { userId: string; welcome: WelcomeInfo }) {
  const [view, setView] = useState<StoredAccessPass | null>(null);
  /** TNT's latest answer (null while it has not arrived). */
  const [pass, setPass] = useState<AccessPass | null>(null);
  const [offline, setOffline] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useWakeLock();
  const [result, closeResult] = useAccessEventWatch(ready && view !== null, welcome.demo);
  const router = useRouter();
  // A valid entry is done with the QR: closing the welcome goes to Hoy. A denial keeps the QR
  // on screen so the member can sort it out at reception and scan again.
  const onCloseResult = () => {
    if (result?.outcome === "granted") router.replace("/");
    else closeResult();
  };
  const titleRef = useRef<HTMLHeadingElement>(null);

  // The device copy first, at once (no network involved).
  useEffect(() => {
    const saved = loadAccessPass(userId);
    if (saved) {
      setView(saved);
      setReady(true);
    }
  }, [userId]);

  // Back online: ask TNT again.
  useEffect(() => {
    const onOnline = () => setAttempt((n) => n + 1);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  useEffect(() => {
    if (!navigator.onLine) {
      setOffline(true);
      setReady(true);
      return;
    }
    const controller = new AbortController();
    fetchFreshPass(controller.signal)
      .then((fresh) => {
        if (!fresh) {
          // Signed out or blocked meanwhile: the page gate redirects.
          router.refresh();
          return;
        }
        setPass(fresh);
        if (fresh.state === "ok") {
          let svg: string | null = null;
          try {
            svg = renderBrandedQrSvg(fresh.qrPayload);
          } catch {
            // Unencodable payload (should not happen with TNT's member codes): keep the device copy.
          }
          if (svg) {
            const stored: StoredAccessPass = {
              userId: fresh.userId,
              memberName: fresh.memberName,
              memberCode: fresh.memberCode,
              statusLabel: fresh.status.label,
              svg,
              savedAt: new Date().toISOString(),
            };
            saveAccessPass(stored);
            setView(stored);
          } else {
            setView(loadAccessPass(userId));
          }
          setOffline(false);
        } else if (fresh.state === "unavailable") {
          // TNT is down: the copy saved on this device (if any) still opens the door.
          setView(loadAccessPass(userId));
          setOffline(true);
        } else {
          // Unlinked, no longer a member, or the integration is off: forget the device copy.
          clearAccessPass();
          setView(null);
          setOffline(false);
        }
        setReady(true);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [userId, attempt, router]);

  const refreshing = pass === null && !offline;
  const status = pass?.state === "ok" ? pass.status : pass?.state === "unavailable" ? pass.lastKnownStatus : null;
  const emptyState = pass?.state ?? "unavailable";

  return (
    <div className="onb-shell fixed inset-0 z-50 overflow-y-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      {/* Keyed by event: a later scan (e.g. granted after a denial) replays the entrance. */}
      {result && <AccessResultOverlay key={result.id} event={result} welcome={welcome} onClose={onCloseResult} returnFocus={titleRef} />}
      <main className="mx-auto flex w-full max-w-xl flex-col gap-6" inert={result ? true : undefined}>
        {/* Always back to Hoy (never history back, which could leave the app from a shortcut). */}
        <PageHeader
          title="Acceso"
          titleRef={titleRef}
          action={
            <Link href="/" aria-label="Cerrar" className="btn-icon">
              <X className="size-6" aria-hidden="true" />
            </Link>
          }
        />

        {!ready ? (
          <div role="status" className="flex flex-col items-center gap-4">
            <div className="skeleton aspect-square w-full max-w-[23rem] rounded-hero" />
            <span className="sr-only">Generando QR…</span>
          </div>
        ) : view ? (
          <div className="flex flex-col items-center gap-5">
            <p className="t-title text-center text-[26px]">{view.memberName}</p>
            {/* Same QR size as the original white screen: up to 352px (23rem plate minus p-2). */}
            <div className="w-full max-w-[23rem] rounded-hero bg-qr-plate p-2 shadow-hero">
              {/* Data URL image: the SVG never runs as markup in the page. Vector shapes, so no pixelated rendering. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(view.svg)}`}
                alt={`Código QR de acceso de ${view.memberName}`}
                className="block aspect-square w-full"
              />
            </div>
            <p className="num text-2xl font-bold tracking-[0.2em] text-ink">{view.memberCode}</p>
            {status && (
              <p className={TONE[status.tone] ?? TONE.neutral}>
                Membresía: {status.label}
              </p>
            )}
            <div className="flex w-full flex-col gap-2">
              {refreshing && (
                <p role="status" className="t-meta flex items-center justify-center gap-2 text-center">
                  <RefreshCw className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" /> Confirmando con TNT…
                </p>
              )}
              {offline && (
                <p className="card-quiet t-meta flex items-start gap-2 text-warning-soft">
                  <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> Sin conexión con TNT: es el QR guardado en este
                  teléfono.
                </p>
              )}
              <p className="t-meta flex items-start justify-center gap-2 text-center">
                <Sun className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> Sube el brillo de la pantalla para que el lector lo lea a la
                primera.
              </p>
            </div>
          </div>
        ) : (
          <div className="card">
            <EmptyState
              icon={QrCode}
              titleAs="h2"
              title={
                emptyState === "unlinked"
                  ? "Vincula tu membresía para ver tu QR"
                  : emptyState === "not_found"
                    ? "No encontramos tu membresía"
                    : emptyState === "disabled"
                      ? "El acceso con QR todavía no está disponible"
                      : "No podemos mostrar tu QR ahora"
              }
              body={
                emptyState === "unlinked"
                  ? "Conecta tu cuenta con tu membresía de TNT y tendrás tu QR aquí, también sin conexión."
                  : emptyState === "not_found"
                    ? "Acércate a recepción para revisar tu membresía."
                    : emptyState === "disabled"
                      ? "Cuando el gimnasio active la conexión con TNT, tu QR aparecerá aquí."
                      : "TNT no responde y este teléfono no tiene un QR guardado. Inténtalo en unos minutos o acércate a recepción."
              }
              action={
                emptyState === "unlinked" ? (
                  <Link href="/vincular" className="btn-primary">
                    Vincular membresía
                  </Link>
                ) : undefined
              }
            />
          </div>
        )}
      </main>
    </div>
  );
}
