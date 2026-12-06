"use client";

import { AlertTriangle, CheckCircle2, Link2Off, RefreshCw, Watch } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { disconnectHealthAction, syncHealthNowAction } from "@/app/perfil/actions";
import { useToast } from "@/components/ui/Toast";

type TypeSummary = { ok: boolean; imported: number; skipped?: number; linked?: number; error?: string };

export interface GoogleHealthCardProps {
  available: boolean;
  state: "disconnected" | "connected" | "reconnect";
  lastSyncAt: string | null;
  summary: Partial<Record<"exercise" | "steps" | "activeMinutes" | "restingHr" | "sleep" | "weight", TypeSummary>>;
  lastError: string | null;
  missingScopes: number;
  /** Result of the OAuth round-trip (?health=…). */
  flash: string | null;
}

const TYPE_LABELS = {
  exercise: "Entrenos",
  steps: "Pasos",
  activeMinutes: "Minutos activos",
  restingHr: "Pulso en reposo",
  sleep: "Sueño",
  weight: "Peso",
} as const;

const FLASH: Record<string, { text: string; error: boolean }> = {
  connected: { text: "Google Health conectado. Sincronizando tus datos…", error: false },
  denied: { text: "No diste permiso: puedes intentarlo de nuevo cuando quieras.", error: true },
  invalid: { text: "La conexión no se pudo verificar. Vuelve a intentarlo.", error: true },
  error: { text: "Google no respondió bien. Vuelve a intentarlo en un rato.", error: true },
  unavailable: { text: "Google Health no está disponible en este servidor.", error: true },
};

function formatWhen(iso: string): string {
  return new Intl.DateTimeFormat("es", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
}

/** Perfil → "Google Health": connect the watch data (Samsung Health → Health Connect → Google Health). */
export function GoogleHealthCard(props: GoogleHealthCardProps) {
  const { show, showAchievements } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const flash = props.flash ? FLASH[props.flash] : null;

  const syncNow = () =>
    startTransition(async () => {
      const result = await syncHealthNowAction();
      if (!result.ok) return show({ title: result.error, variant: "error" });
      show({ title: result.data.message, variant: result.data.status === "ok" ? "info" : "error" });
      if (result.data.unlocked.length) showAchievements(result.data.unlocked);
      router.refresh();
    });

  // Right after connecting: first sync (last 30 days) without waiting for the hourly auto-sync.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (props.flash === "connected" && props.state === "connected" && !autoStarted.current) {
      autoStarted.current = true;
      syncNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.flash, props.state]);

  const disconnect = () =>
    startTransition(async () => {
      if (!window.confirm("¿Desconectar Google Health? Los datos ya importados se conservan.")) return;
      const result = await disconnectHealthAction();
      show(result.ok ? { title: "Google Health desconectado", variant: "info" } : { title: result.error, variant: "error" });
      router.refresh();
    });

  return (
    <section id="google-health">
      <h2 className="section-title">
        <Watch className="size-4 text-sky-300" /> Google Health
      </h2>
      <div className="card flex flex-col gap-3">
        {flash && (
          <p className={`rounded-xl px-3 py-2 text-sm ${flash.error ? "bg-red-500/10 text-red-200" : "bg-lime-400/10 text-lime-200"}`}>
            {flash.text}
          </p>
        )}

        {!props.available ? (
          <p className="text-sm text-zinc-400">
            La sincronización con el reloj no está disponible: el servidor no tiene configurado el acceso a Google
            (AUTH_GOOGLE_ID). Pídeselo a quien administra la app.
          </p>
        ) : props.state === "disconnected" ? (
          <>
            <p className="text-sm text-zinc-400">
              Importa del reloj tus entrenos de cardio, pasos, sueño, pulso en reposo y peso. Funciona con Samsung Health
              a través de Health Connect y la app Google Health.
            </p>
            <a href="/api/health/connect" className="btn-primary">
              <Watch className="size-4" /> Conectar Google Health
            </a>
          </>
        ) : props.state === "reconnect" ? (
          <>
            <p className="flex items-start gap-2 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {props.lastError ?? "La conexión con Google Health caducó."} Tus datos importados siguen aquí.
            </p>
            <div className="flex gap-2">
              <a href="/api/health/connect" className="btn-primary flex-1">
                <RefreshCw className="size-4" /> Reconectar
              </a>
              <button type="button" onClick={disconnect} disabled={pending} className="btn-secondary px-3">
                <Link2Off className="size-4" /> Desconectar
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="flex items-center gap-2 text-sm text-zinc-300">
              <CheckCircle2 className="size-4 text-lime-300" />
              {props.lastSyncAt ? `Última sincronización: ${formatWhen(props.lastSyncAt)}` : "Conectado: aún sin sincronizar."}
            </p>
            {props.missingScopes > 0 && (
              <p className="text-xs text-amber-200">
                No diste permiso para todos los datos. Reconecta y marca todas las casillas para importarlo todo.
              </p>
            )}
            {Object.keys(props.summary).length > 0 && (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-zinc-400">
                {(Object.keys(TYPE_LABELS) as (keyof typeof TYPE_LABELS)[]).map((type) => {
                  const s = props.summary[type];
                  if (!s) return null;
                  return (
                    <li key={type} className={s.ok ? "" : "text-amber-200"} title={s.error}>
                      {TYPE_LABELS[type]}: {s.ok ? `${s.imported} nuevos` : "error"}
                      {s.linked ? ` · ${s.linked} ya registrados` : ""}
                    </li>
                  );
                })}
              </ul>
            )}
            {props.lastError && <p className="text-xs text-amber-200">{props.lastError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={syncNow} disabled={pending} className="btn-primary flex-1">
                <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} /> Sincronizar ahora
              </button>
              <button type="button" onClick={disconnect} disabled={pending} className="btn-secondary px-3">
                <Link2Off className="size-4" /> Desconectar
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
