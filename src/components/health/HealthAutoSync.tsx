"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const STORAGE_KEY = "jamgym:health-auto-sync";
const INTERVAL_MS = 60 * 60 * 1000;

/**
 * Fire-and-forget Google Health sync after the app loads (at most once per hour per tab;
 * the server throttles per user too). Never blocks rendering; refreshes the page data only
 * when something new was imported.
 */
export function HealthAutoSync() {
  const router = useRouter();
  useEffect(() => {
    let last = 0;
    try {
      last = Number(window.localStorage.getItem(STORAGE_KEY)) || 0;
    } catch {
      // storage unavailable (private mode): rely on the server throttle
    }
    if (Date.now() - last < INTERVAL_MS) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, String(Date.now()));
      } catch {
        // ignore
      }
      fetch("/api/health/sync", { method: "POST" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { imported?: boolean } | null) => {
          if (data?.imported) router.refresh();
        })
        .catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [router]);
  return null;
}
