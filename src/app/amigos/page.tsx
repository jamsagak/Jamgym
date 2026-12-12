import { Link2, Search, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/social/Avatar";
import { FriendActions } from "@/components/social/FriendActions";
import { InviteLinkCard } from "@/components/social/InviteLinkCard";
import { UserSearch } from "@/components/social/UserSearch";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListRow } from "@/components/ui/ListRow";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { listBlockedUsers, listFriendRequests, listFriends, type PersonCard } from "@/server/social/friends";
import { getFriendInviteToken } from "@/server/social/usernames";
import { requireUser } from "@/server/users/currentUser";
import { brand } from "@/brand";

export const dynamic = "force-dynamic";
export const metadata = { title: "Amigos" };

const TABS = [
  { id: "amigos", label: "Amigos" },
  { id: "solicitudes", label: "Solicitudes" },
  { id: "buscar", label: "Buscar" },
  { id: "enlace", label: "Mi enlace" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const isTab = (value: unknown): value is Tab => TABS.some((t) => t.id === value);

export default async function FriendsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const { tab: rawTab } = await searchParams;
  const tab: Tab = isTab(rawTab) ? rawTab : "amigos";
  const [friends, requests] = await Promise.all([listFriends(user.id), listFriendRequests(user.id)]);

  return (
    <main className="flex flex-col gap-8">
      <div>
        <PageHeader
          title="Amigos"
          back={{ fallback: "/perfil" }}
          action={
            <Link href="/juntos" className="btn-icon" aria-label="Entrenar juntos" title="Entrenar juntos">
              <Users className="size-5" strokeWidth={1.75} />
            </Link>
          }
          subtitle={
            <>
              Tu usuario: <span className="num text-ink-2">@{user.username}</span>
            </>
          }
        />
        <SegmentedControl
          label="Secciones de amigos"
          active={tab}
          items={TABS.map((t) => ({
            key: t.id,
            label: t.label,
            href: t.id === "amigos" ? "/amigos" : `/amigos?tab=${t.id}`,
            count: t.id === "solicitudes" ? requests.received.length : undefined,
          }))}
        />
      </div>

      {tab === "amigos" && <FriendsTab friends={friends} userId={user.id} />}
      {tab === "solicitudes" && <RequestsTab requests={requests} />}
      {tab === "buscar" && <UserSearch />}
      {tab === "enlace" && <InviteLinkCard token={await getFriendInviteToken(user.id)} username={user.username} />}
    </main>
  );
}

/** A tappable person row (avatar, name and @usuario) for a `.list-group`. */
function PersonLinkRow({ person }: { person: PersonCard }) {
  return (
    <ListRow
      href={`/amigos/${person.username}`}
      leading={<Avatar name={person.name} username={person.username} image={person.image} />}
      title={<span className="block truncate">{person.name || `@${person.username}`}</span>}
      subtitle={person.name ? <span className="num">@{person.username}</span> : undefined}
      chevron
    />
  );
}

/** A person with actions stacked under the name, so it is never squeezed on narrow screens. */
function PersonActionRow({ person, children }: { person: PersonCard; children?: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-3 px-4 py-3">
      <Link href={`/amigos/${person.username}`} className="flex min-h-11 min-w-0 items-center gap-3">
        <Avatar name={person.name} username={person.username} image={person.image} />
        <span className="flex min-w-0 flex-col">
          <span className="t-headline truncate text-[15px]">{person.name || `@${person.username}`}</span>
          {person.name && <span className="t-meta num truncate">@{person.username}</span>}
        </span>
      </Link>
      {children}
    </li>
  );
}

async function FriendsTab({ friends, userId }: { friends: PersonCard[]; userId: string }) {
  const blocked = await listBlockedUsers(userId);
  return (
    <>
      {friends.length > 0 && (
        <section>
          <SectionHeader title={`${friends.length} ${friends.length === 1 ? "amigo" : "amigos"}`} />
          <ul className="list-group">
            {friends.map((f) => (
              <li key={f.username}>
                <PersonLinkRow person={f} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {friends.length <= 1 && (
        <section className="card">
          {friends.length === 0 ? (
            <EmptyState
              icon={UserPlus}
              title="Suma a tu gente"
              body={`Todavía no tienes amigos en ${brand.shortName}. Comparte tu enlace o busca por usuario.`}
              action={
                <>
                  <Link href="/amigos?tab=buscar" className="btn-secondary">
                    <Search className="size-5" strokeWidth={1.75} /> Buscar por usuario
                  </Link>
                  <Link href="/amigos?tab=enlace" className="btn-ghost">
                    <Link2 className="size-5" strokeWidth={1.75} /> Compartir mi enlace
                  </Link>
                </>
              }
            />
          ) : (
            <EmptyState
              icon={UserPlus}
              title="Suma a tu gente"
              body="Comparte tu enlace o busca por usuario."
              action={
                <Link href="/amigos?tab=buscar" className="btn-secondary">
                  <Search className="size-5" strokeWidth={1.75} /> Buscar amigos
                </Link>
              }
              compact
            />
          )}
        </section>
      )}
      {blocked.length > 0 && (
        <section>
          <SectionHeader title="Bloqueados" />
          <ul className="list-group">
            {blocked.map((b) => (
              <PersonActionRow key={b.username} person={b}>
                <FriendActions username={b.username} displayName={b.name || `@${b.username}`} relation="blocking" requestId={null} compact />
              </PersonActionRow>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function RequestsTab({ requests }: { requests: Awaited<ReturnType<typeof listFriendRequests>> }) {
  return (
    <>
      <section>
        <SectionHeader title="Recibidas" />
        {requests.received.length === 0 ? (
          <p className="card-quiet t-meta">No tienes solicitudes pendientes.</p>
        ) : (
          <ul className="list-group">
            {requests.received.map((r) => (
              <PersonActionRow key={r.requestId} person={r}>
                <FriendActions
                  username={r.username}
                  displayName={r.name || `@${r.username}`}
                  relation="request_received"
                  requestId={r.requestId}
                  compact
                />
              </PersonActionRow>
            ))}
          </ul>
        )}
      </section>
      <section>
        <SectionHeader title="Enviadas" />
        {requests.sent.length === 0 ? (
          <p className="card-quiet t-meta">No has enviado solicitudes pendientes.</p>
        ) : (
          <ul className="list-group">
            {requests.sent.map((r) => (
              <PersonActionRow key={r.requestId} person={r}>
                <FriendActions
                  username={r.username}
                  displayName={r.name || `@${r.username}`}
                  relation="request_sent"
                  requestId={r.requestId}
                  compact
                />
              </PersonActionRow>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
