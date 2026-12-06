"use client";

import { useEffect } from "react";

/** Registers /sw.js in production (skipped in dev so it never interferes with hot reload). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
      console.error("[pwa] service worker registration failed", error);
    });
  }, []);
  return null;
}
