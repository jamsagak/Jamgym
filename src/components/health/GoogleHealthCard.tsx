"use client";

import { AlertTriangle, CheckCircle2, Link2Off, RefreshCw, Watch } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { disconnectHealthAction, syncHealthNowAction } from "@/app/perfil/actions";
import { DetailsRow } from "@/components/profile/DetailsRow";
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
  /** Admins get the technical reason when the server has no Google access configured. */
  isAdmin: boolean;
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

const STATUS: Record<GoogleHealthCardProps["state"], string> = {
  disconnected: "Sin conectar",
  connected: "Conectado",
  reconnect: "Hay que reconectar",
};

/**
 * Perfil → "Google Health" row (inside a `.list-group`) that unfolds into the connection
 * details: connect the watch data (Samsung Health → Health Connect → Google Health).
 */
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

  // Links to /perfil#google-health (Cuerpo, OAuth callback) unfold the row.
  useEffect(() => {
    if (window.location.hash === "#google-health") {
      const row = document.getElementById("google-health");
      if (row instanceof HTMLDetailsElement) row.open = true;
    }
  }, []);

  const disconnect = () =>
    startTransition(async () => {
      if (!window.confirm("¿Desconectar Google Health? Los datos ya importados se conservan.")) return;
      const result = await disconnectHealthAction();
      show(result.ok ? { title: "Google Health desconectado", variant: "info" } : { title: result.error, variant: "error" });
      router.refresh();
    });

  return (
    <DetailsRow
      id="google-health"
      icon={Watch}
      title="Google Health"
      subtitle={props.available ? STATUS[props.state] : props.isAdmin ? "No configurado" : "No disponible"}
      trailing={
        props.available && props.state === "reconnect" ? <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" /> : undefined
      }
      defaultOpen={Boolean(flash)}
    >
      <div className="flex flex-col gap-3">
        {flash && (
          <p className={`t-meta rounded-control px-3 py-2 ${flash.error ? "bg-danger/10 text-danger" : "bg-success/10 text-success"}`}>
            {flash.text}
          </p>
        )}

        {!props.available ? (
          props.isAdmin ? (
            <p className="t-meta">
              La sincronización con el reloj no está disponible: el servidor no tiene configurado el acceso a Google (AUTH_GOOGLE_ID).
            </p>
          ) : (
            <p className="t-meta">La sincronización con el reloj todavía no está disponible. Pídeselo a quien administra la app.</p>
          )
        ) : props.state === "disconnected" ? (
          <>
            <p className="t-meta">
              Importa del reloj tus entrenos de cardio, pasos, sueño, pulso en reposo y peso. Funciona con Samsung Health
              a través de Health Connect y la app Google Health.
            </p>
            <a href="/api/health/connect" className="btn-primary">
              <Watch className="size-4" /> Conectar Google Health
            </a>
          </>
        ) : props.state === "reconnect" ? (
          <>
            <p className="t-meta flex items-start gap-2 text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {props.lastError ?? "La conexión con Google Health venció."} Tus datos importados siguen aquí.
            </p>
            <div className="flex gap-2">
              <a href="/api/health/connect" className="btn-primary flex-1">
                <RefreshCw className="size-4" /> Reconectar
              </a>
              <button type="button" onClick={disconnect} disabled={pending} className="btn-ghost h-12">
                <Link2Off className="size-4" /> Desconectar
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="t-meta flex items-center gap-2 text-ink-2">
              <CheckCircle2 className="size-4 text-success" />
              {props.lastSyncAt ? `Última sincronización: ${formatWhen(props.lastSyncAt)}` : "Conectado: aún sin sincronizar."}
            </p>
            {props.missingScopes > 0 && (
              <p className="t-meta text-warning">
                No diste permiso para todos los datos. Reconecta y marca todas las casillas para importarlo todo.
              </p>
            )}
            {Object.keys(props.summary).length > 0 && (
              <ul className="t-meta grid grid-cols-2 gap-x-3 gap-y-1">
                {(Object.keys(TYPE_LABELS) as (keyof typeof TYPE_LABELS)[]).map((type) => {
                  const s = props.summary[type];
                  if (!s) return null;
                  return (
                    <li key={type} className={s.ok ? "" : "text-warning"} title={s.error}>
                      {TYPE_LABELS[type]}: {s.ok ? `${s.imported} nuevos` : "error"}
                      {s.linked ? ` · ${s.linked} ya registrados` : ""}
                    </li>
                  );
                })}
              </ul>
            )}
            {props.lastError && <p className="t-meta text-warning">{props.lastError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={syncNow} disabled={pending} className="btn-primary flex-1">
                <RefreshCw className={`size-4 ${pending ? "motion-safe:animate-spin" : ""}`} /> Sincronizar ahora
              </button>
              <button type="button" onClick={disconnect} disabled={pending} className="btn-ghost h-12">
                <Link2Off className="size-4" /> Desconectar
              </button>
            </div>
          </>
        )}
      </div>
    </DetailsRow>
  );
}
