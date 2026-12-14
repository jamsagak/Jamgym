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
import { friendsPreview, seeAllLabel } from "./juntosFriendsPreview";
import { friendRowSubtitle } from "./juntosTabs";

/**
 * "Amigos" tab of Entrenar juntos, a short preview: the username search first, then the
 * newest received requests and a few friends (those with something today first), each
 * with a "Ver todos (N)" link to the full lists in /amigos. Server component: the inputs
 * keep user ids, so only usernames reach the client components.
 *
 * The loaders already cap the rows (`received`, `byUsername`, `today`); the totals come
 * from getFriendCounts.
 */
export function JuntosFriendsTab({
  friendCount,
  pendingReceived,
  received,
  byUsername,
  today,
}: {
  /** All friends. */
  friendCount: number;
  /** All pending received requests. */
  pendingReceived: number;
  /** The newest received requests (at most REQUESTS_PREVIEW). */
  received: FriendRequestView[];
  /** The start of the friends list by username (2 × FRIENDS_PREVIEW rows, see friendsPreview). */
  byUsername: PersonCard[];
  /** Friends with something today (at most FRIENDS_PREVIEW), in their own order. */
  today: FriendTrainingToday[];
}) {
  const todayByUsername = new Map(today.map((f) => [f.username, f]));
  const friends = friendsPreview<PersonCard>(today, byUsername);

  return (
    <>
      <section aria-labelledby="juntos-buscar">
        {/* Without friends the empty state below already offers the link. */}
        <SectionHeader
          id="juntos-buscar"
          title="Agregar amigos"
          action={friends.length > 0 ? { href: "/amigos?tab=enlace", label: "Mi enlace" } : undefined}
        />
        <UserSearch />
      </section>

      {received.length > 0 && (
        <section aria-labelledby="juntos-solicitudes">
          <SectionHeader
            id="juntos-solicitudes"
            title="Solicitudes"
            action={{ href: "/amigos?tab=solicitudes", label: seeAllLabel("Ver todas", pendingReceived, received.length) }}
          />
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
              title={`${friendCount} ${friendCount === 1 ? "amigo" : "amigos"}`}
              action={{ href: "/amigos", label: friendCount > friends.length ? seeAllLabel("Ver todos", friendCount, friends.length) : "Administrar" }}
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
                body={`Todavía no tienes amigos en ${brand.shortName}. Búscalos por usuario aquí arriba o comparte tu enlace.`}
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
    </>
  );
}
