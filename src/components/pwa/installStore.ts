"use client";

/**
 * Captures the browser's install prompt as early as possible (Chrome/Edge/Samsung
 * Internet fire `beforeinstallprompt` once, often before React mounts) and shares
 * it with the install banner and the "Instalar app" button in Perfil.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallPlatform = "prompt" | "ios" | "none";

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    // Keep the event so our own UI can open the native dialog at the right moment.
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    notify();
  });
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True when the app is already running installed (home screen / app window). */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return installed || window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

/** iPhone/iPad Safari: no install event exists, the user must use Share → Add to Home Screen. */
function isIosSafari(): boolean {
  const ua = window.navigator.userAgent;
  const iOS = /iphone|ipad|ipod/i.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  const otherBrowser = /crios|fxios|edgios|opios/i.test(ua);
  return iOS && !otherBrowser;
}

export function installPlatform(): InstallPlatform {
  if (typeof window === "undefined" || isStandalone()) return "none";
  if (deferred) return "prompt";
  if (isIosSafari()) return "ios";
  return "none";
}

/** Opens the native install dialog. Returns true if the user accepted. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  await event.prompt();
  const { outcome } = await event.userChoice;
  // The event can only be used once.
  deferred = null;
  notify();
  return outcome === "accepted";
}
