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

/** "ios-safari" / "ios-chrome": no install event on iPhone, the user adds it from the Share menu. */
export type InstallPlatform = "prompt" | "ios-safari" | "ios-chrome" | "none";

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

/**
 * The iPhone/iPad browser we can guide through Share → "Agregar a inicio": Safari, or
 * Chrome (which can add web apps to the home screen since iOS 16.4). Other iOS browsers
 * and in-app browsers get no install UI.
 */
export function iosInstallBrowser(ua: string, maxTouchPoints: number): "safari" | "chrome" | null {
  const iOS = /iphone|ipad|ipod/i.test(ua) || (ua.includes("Macintosh") && maxTouchPoints > 1);
  if (!iOS) return null;
  if (/crios/i.test(ua)) return "chrome";
  // Other browsers and in-app web views (Instagram, Facebook...) cannot add to the home screen.
  if (/fxios|edgios|opios|gsa\/|fban|fbav|instagram|line\//i.test(ua)) return null;
  return /safari/i.test(ua) ? "safari" : null;
}

export function installPlatform(): InstallPlatform {
  if (typeof window === "undefined" || isStandalone()) return "none";
  if (deferred) return "prompt";
  const ios = iosInstallBrowser(window.navigator.userAgent, window.navigator.maxTouchPoints);
  if (ios) return ios === "chrome" ? "ios-chrome" : "ios-safari";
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
