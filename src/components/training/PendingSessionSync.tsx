"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useToast } from "@/components/ui/Toast";
import { flushOutbox } from "./player/sync";
import { shortDate } from "./TrainingEntry";

/**
 * Saves guided sessions that ended offline (the outbox) as soon as the app has a
 * connection again: on load, on the `online` event and whenever the app becomes visible.
 * Renders nothing; tells the athlete when a pending session was saved or rejected.
 */
export function PendingSessionSync() {
  const router = useRouter();
  const pathname = usePathname();
  const { show, showAchievements } = useToast();
  const signedOut = pathname.startsWith("/login");

  useEffect(() => {
    if (signedOut) return;
    let alive = true;
    const flush = () => {
      if (document.visibilityState !== "visible") return;
      void flushOutbox().then((done) => {
        if (!alive || !done.length) return;
        for (const { session, result } of done) {
          if (result.status === "saved") {
            show({
              variant: "info",
              title: `Guardamos tu entrenamiento del ${shortDate(session.date)}`,
              description: session.title,
            });
            showAchievements(result.unlocked);
          } else if (result.status === "error") {
            show({
              variant: "error",
              title: `No pudimos guardar tu entrenamiento del ${shortDate(session.date)}`,
              description: `${result.error} Revísalo en Hoy.`,
            });
          }
        }
        router.refresh();
      });
    };
    flush();
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      alive = false;
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, [signedOut, router, show, showAchievements]);

  return null;
}
