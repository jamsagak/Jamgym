import { Link2, UserPlus } from "lucide-react";
import Link from "next/link";
import { FriendActions } from "@/components/social/FriendActions";
import { PersonActionRow, PersonLinkRow } from "@/components/social/PersonRows";
import { UserSearch } from "@/components/social/UserSearch";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { brand } from "@/brand";
import type { FriendTrainingToday } from "@/server/social/activity";
import type { FriendRequestView, PersonCard } from "@/server/social/friends";
import { friendRowSubtitle } from "./juntosTabs";

/**
 * "Amigos" tab of Entrenar juntos: requests waiting for an answer, the friends list (with
 * today's status when the friend shares it) and the username search. Server component:
 * the inputs keep user ids, so only usernames reach the client components.
 */
export function JuntosFriendsTab({
  friends,
  received,
  today,
}: {
  friends: PersonCard[];
  received: FriendRequestView[];
  today: FriendTrainingToday[];
}) {
  const todayByUsername = new Map(today.map((f) => [f.username, f]));

  return (
    <>
      {received.length > 0 && (
        <section aria-labelledby="juntos-solicitudes">
          <SectionHeader id="juntos-solicitudes" title="Solicitudes" action={{ href: "/amigos?tab=solicitudes", label: "Ver todas" }} />
          <ul className="list-group">
            {received.map((r) => (
              <PersonActionRow key={r.requestId} person={r}>
                <FriendActions
                  username={r.username}
                  displayName={r.name?.trim() || `@${r.username}`}
                  relation="request_received"
                  requestId={r.requestId}
                  compact
                />
              </PersonActionRow>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="juntos-amigos">
        {friends.length > 0 ? (
          <>
            <SectionHeader
              id="juntos-amigos"
              title={`${friends.length} ${friends.length === 1 ? "amigo" : "amigos"}`}
              action={{ href: "/amigos", label: "Administrar" }}
            />
            <ul className="list-group">
              {friends.map((f) => (
                <li key={f.username}>
                  <PersonLinkRow person={f} subtitle={friendRowSubtitle(f, todayByUsername.get(f.username))} />
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <h2 id="juntos-amigos" className="sr-only">
              Amigos
            </h2>
            <div className="card">
              <EmptyState
                icon={UserPlus}
                title="Suma a tu gente"
                body={`Todavía no tienes amigos en ${brand.shortName}. Búscalos por usuario aquí abajo o comparte tu enlace.`}
                action={
                  <Link href="/amigos?tab=enlace" className="btn-secondary">
                    <Link2 className="size-5" strokeWidth={1.75} /> Compartir mi enlace
                  </Link>
                }
              />
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="juntos-buscar">
        <SectionHeader id="juntos-buscar" title="Agregar amigos" action={friends.length > 0 ? { href: "/amigos?tab=enlace", label: "Mi enlace" } : undefined} />
        <UserSearch />
      </section>
    </>
  );
}
