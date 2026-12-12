import { ChevronRight, Handshake, Users } from "lucide-react";
import Link from "next/link";

/** Perfil → "Amigos" (count and pending requests badge, to /amigos) and "Entrenar juntos" (to /juntos). */
export function FriendsCard({ friends, pendingReceived }: { friends: number; pendingReceived: number }) {
  return (
    <div className="card flex flex-col divide-y divide-line p-0">
      <Link
        href={pendingReceived > 0 ? "/amigos?tab=solicitudes" : "/amigos"}
        className="flex items-center gap-3 rounded-t-2xl p-4 hover:bg-raised/40"
      >
        <Users className="size-5 text-accent" aria-hidden="true" />
        <span className="flex-1">
          <span className="block font-medium">Amigos</span>
          <span className="block text-sm text-muted">
            {friends === 0 ? "Busca a tus amigos o comparte tu enlace" : `${friends} ${friends === 1 ? "amigo" : "amigos"}`}
          </span>
        </span>
        {pendingReceived > 0 && (
          <span className="chip bg-brand text-on-brand" aria-label={`${pendingReceived} solicitudes pendientes`}>
            {pendingReceived} {pendingReceived === 1 ? "solicitud" : "solicitudes"}
          </span>
        )}
        <ChevronRight className="size-4 text-faint" aria-hidden="true" />
      </Link>
      <Link href="/juntos" className="flex items-center gap-3 rounded-b-2xl p-4 hover:bg-raised/40">
        <Handshake className="size-5 text-accent" aria-hidden="true" />
        <span className="flex-1">
          <span className="block font-medium">Entrenar juntos</span>
          <span className="block text-sm text-muted">Sesiones, ranking semanal y retos</span>
        </span>
        <ChevronRight className="size-4 text-faint" aria-hidden="true" />
      </Link>
    </div>
  );
}
