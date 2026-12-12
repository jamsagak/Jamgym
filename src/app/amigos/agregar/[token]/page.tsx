import { Link2Off } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/social/Avatar";
import { FriendActions } from "@/components/social/FriendActions";
import { getFriendProfile } from "@/server/social/profile";
import { findUserIdByInviteToken } from "@/server/social/usernames";
import { getUserById } from "@/server/users/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agregar amigo · Jamgym" };

/**
 * Personal invite link. It never bypasses the app invitation: requireUser sends people
 * without a session to /login and people without access to /sin-invitacion.
 */
export default async function AddFriendPage({ params }: { params: Promise<{ token: string }> }) {
  const user = await requireUser();
  const { token } = await params;
  const ownerId = await findUserIdByInviteToken(decodeURIComponent(token));
  const owner = ownerId ? await getUserById(ownerId) : null;
  const profile = owner?.username ? await getFriendProfile(user.id, owner.username) : null;

  if (!profile) {
    return (
      <main className="flex flex-col gap-5">
        <h1 className="text-2xl font-bold">Agregar amigo</h1>
        <section className="card flex flex-col items-center gap-3 py-8 text-center">
          <Link2Off className="size-10 text-zinc-500" aria-hidden="true" />
          <p className="text-sm text-zinc-300">Este enlace no es válido o ha caducado. Pide a tu amigo que te envíe su enlace actual.</p>
          <Link href="/amigos?tab=buscar" className="btn-secondary">
            Buscar por usuario
          </Link>
        </section>
      </main>
    );
  }

  const { person, relation } = profile;
  const displayName = person.name || `@${person.username}`;
  return (
    <main className="flex flex-col gap-5">
      <h1 className="text-2xl font-bold">Agregar amigo</h1>
      <section className="card flex flex-col items-center gap-3 text-center">
        <Avatar name={person.name} username={person.username} image={person.image} size="lg" />
        <div>
          <p className="text-xl font-bold">{displayName}</p>
          <p className="text-sm text-zinc-400">@{person.username}</p>
        </div>
        {relation === "self" ? (
          <p className="text-sm text-zinc-400">Este es tu enlace personal. Compártelo para que te envíen solicitudes.</p>
        ) : relation === "friends" ? (
          <p className="text-sm text-lime-300">Ya sois amigos.</p>
        ) : (
          <FriendActions username={person.username} displayName={displayName} relation={relation} requestId={profile.requestId} />
        )}
        <Link href={`/amigos/${person.username}`} className="text-xs text-zinc-400 hover:text-zinc-200">
          Ver perfil
        </Link>
      </section>
    </main>
  );
}
