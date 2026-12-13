import { Crown, Sparkles, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { COACH_TEMPORARILY_UNAVAILABLE_MESSAGE } from "@/ai/coach";
import { brand } from "@/brand";

/** /coach for people without the coach: a friendly premium card, no message box. */
export function CoachPremiumCard() {
  return (
    <div className="card">
      <EmptyState
        icon={Crown}
        titleAs="h2"
        title={`${brand.coachName} es premium`}
        body="Tu entrenador con IA registra tus entrenamientos, ajusta tu rutina y responde tus dudas. Consulta en recepción cómo activarlo."
        action={
          <Link href="/" className="btn-primary">
            Volver a Hoy
          </Link>
        }
      />
    </div>
  );
}

/**
 * /coach for members who have the coach while the server cannot run it: no upsell (they
 * already have it), no configuration details.
 */
export function CoachTemporarilyUnavailableCard() {
  return (
    <div className="card">
      <EmptyState
        icon={Sparkles}
        titleAs="h2"
        title={`${brand.coachName} no está disponible`}
        body={COACH_TEMPORARILY_UNAVAILABLE_MESSAGE}
        action={
          <Link href="/" className="btn-primary">
            Volver a Hoy
          </Link>
        }
      />
    </div>
  );
}

/** /coach for admins when the server has no Claude credentials (members see the premium card). */
export function CoachNotConfiguredNotice() {
  return (
    <div className="card flex flex-col gap-3 border-warning/30">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-control bg-warning/12 text-warning">
          <TriangleAlert className="size-5" strokeWidth={1.75} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="t-label">Solo lo ven los administradores</p>
          <p className="t-meta text-warning-soft">
            El coach no está configurado en este servidor (falta ANTHROPIC_API_KEY). Los socios ven la tarjeta de coach premium.
          </p>
        </div>
      </div>
      <Link href="/" className="btn-secondary self-start">
        Volver a Hoy
      </Link>
    </div>
  );
}
