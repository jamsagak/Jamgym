import { Link2Off } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/social/Avatar";
import { FriendActions } from "@/components/social/FriendActions";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { getFriendProfile } from "@/server/social/profile";
import { findUserIdByInviteToken } from "@/server/social/usernames";
import { getUserById } from "@/server/users/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agregar amigo" };

/**
 * Personal invite link. It never bypasses the app invitation: requireUser sends people
 * without a session to /login and people without access to /sin-invitacion.
 */
export default async function AddFriendPage({ params }: { params: Promise<{ token: string }> }) {
  const user = await requireUser();
  const { token: rawToken } = await params;
  const token = decodeURIComponent(rawToken);
  const ownerId = await findUserIdByInviteToken(token);
  const owner = ownerId ? await getUserById(ownerId) : null;
  // The link is the owner's consent: it works even when they hide from search.
  const profile = owner?.username ? await getFriendProfile(user.id, owner.username, { viaInvite: true }) : null;

  if (!profile) {
    return (
      <main className="flex flex-col gap-8">
        <PageHeader title="Agregar amigo" />
        <section className="card">
          <EmptyState
            icon={Link2Off}
            title="Enlace no válido"
            body="Este enlace no es válido o ya venció. Pide a tu amigo que te envíe su enlace actual."
            action={
              <Link href="/amigos?tab=buscar" className="btn-secondary">
                Buscar por usuario
              </Link>
            }
          />
        </section>
      </main>
    );
  }

  const { person, relation } = profile;
  const displayName = person.name || `@${person.username}`;
  return (
    <main className="flex flex-col gap-8">
      <PageHeader title="Agregar amigo" />
      <section className="card-hero flex flex-col items-center gap-4 text-center">
        <Avatar name={person.name} username={person.username} image={person.image} size="lg" ring="brand" />
        <div>
          <p className="t-title">{displayName}</p>
          <p className="t-meta num">@{person.username}</p>
        </div>
        {relation === "self" ? (
          <p className="t-meta text-ink-2">Este es tu enlace personal. Compártelo para que te envíen solicitudes.</p>
        ) : relation === "friends" ? (
          <p className="chip-success">Ya son amigos.</p>
        ) : (
          <FriendActions
            username={person.username}
            displayName={displayName}
            relation={relation}
            requestId={profile.requestId}
            inviteToken={token}
          />
        )}
        {/* A stranger's profile shows nothing more than this card (and may be hidden from them). */}
        {relation !== "none" && (
          <Link href={`/amigos/${person.username}`} className="btn-ghost btn-sm">
            Ver perfil
          </Link>
        )}
      </section>
    </main>
  );
}
