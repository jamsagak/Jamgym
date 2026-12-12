import { ChevronRight, Users } from "lucide-react";
import Link from "next/link";

/** Perfil → "Amigos": friend count and pending requests badge, linking to /amigos. */
export function FriendsCard({ friends, pendingReceived }: { friends: number; pendingReceived: number }) {
  return (
    <Link href={pendingReceived > 0 ? "/amigos?tab=solicitudes" : "/amigos"} className="card flex items-center gap-3 hover:border-zinc-700">
      <Users className="size-5 text-lime-300" aria-hidden="true" />
      <span className="flex-1">
        <span className="block font-medium">Amigos</span>
        <span className="block text-sm text-zinc-400">
          {friends === 0 ? "Busca a tus amigos o comparte tu enlace" : `${friends} ${friends === 1 ? "amigo" : "amigos"}`}
        </span>
      </span>
      {pendingReceived > 0 && (
        <span className="chip bg-lime-400 text-zinc-950" aria-label={`${pendingReceived} solicitudes pendientes`}>
          {pendingReceived} {pendingReceived === 1 ? "solicitud" : "solicitudes"}
        </span>
      )}
      <ChevronRight className="size-4 text-zinc-500" aria-hidden="true" />
    </Link>
  );
}
