import { ArrowLeft, Handshake, Link2, Search, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { Avatar, PersonName } from "@/components/social/Avatar";
import { FriendActions } from "@/components/social/FriendActions";
import { InviteLinkCard } from "@/components/social/InviteLinkCard";
import { UserSearch } from "@/components/social/UserSearch";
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
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-2">
        <Link href="/perfil" className="btn-secondary px-2 py-2" aria-label="Volver a Perfil">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">Amigos</h1>
          <p className="truncate text-sm text-muted">Tu usuario: @{user.username}</p>
        </div>
        <Link href="/juntos" className="btn-secondary shrink-0 px-3 py-2 text-sm">
          <Handshake className="size-4" /> Entrenar juntos
        </Link>
      </header>

      <nav aria-label="Secciones de amigos" className="grid grid-cols-4 gap-1 rounded-2xl border border-line bg-surface/70 p-1">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.id === "amigos" ? "/amigos" : `/amigos?tab=${t.id}`}
            aria-current={tab === t.id ? "page" : undefined}
            className={`relative rounded-xl px-1 py-2 text-center text-xs font-semibold transition ${
              tab === t.id ? "bg-brand text-on-brand" : "text-muted hover:text-ink"
            }`}
          >
            {t.label}
            {t.id === "solicitudes" && requests.received.length > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-on-brand">
                {requests.received.length}
              </span>
            )}
          </Link>
        ))}
      </nav>

      {tab === "amigos" && <FriendsTab friends={friends} userId={user.id} />}
      {tab === "solicitudes" && <RequestsTab requests={requests} />}
      {tab === "buscar" && <UserSearch />}
      {tab === "enlace" && <InviteLinkCard token={await getFriendInviteToken(user.id)} username={user.username} />}
    </main>
  );
}

/** A person with optional actions, stacked under the name so it is never squeezed on narrow screens. */
function PersonRow({ person, children }: { person: PersonCard; children?: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <Link href={`/amigos/${person.username}`} className="flex min-w-0 items-center gap-3">
        <Avatar name={person.name} username={person.username} image={person.image} />
        <PersonName name={person.name} username={person.username} />
      </Link>
      {children}
    </li>
  );
}

async function FriendsTab({ friends, userId }: { friends: PersonCard[]; userId: string }) {
  const blocked = await listBlockedUsers(userId);
  return (
    <>
      {friends.length === 0 ? (
        <section className="card flex flex-col items-center gap-3 py-8 text-center">
          <Users className="size-10 text-accent/60" aria-hidden="true" />
          <p className="text-sm text-muted">Todavía no tienes amigos en {brand.shortName}. Búscalos por su usuario o comparte tu enlace.</p>
          <div className="flex w-full gap-2">
            <Link href="/amigos?tab=buscar" className="btn-primary flex-1">
              <Search className="size-4" /> Buscar
            </Link>
            <Link href="/amigos?tab=enlace" className="btn-secondary flex-1">
              <Link2 className="size-4" /> Mi enlace
            </Link>
          </div>
        </section>
      ) : (
        <section>
          <h2 className="section-title">
            <Users className="size-4 text-accent" /> {friends.length} {friends.length === 1 ? "amigo" : "amigos"}
          </h2>
          <ul className="card flex flex-col divide-y divide-line p-0">
            {friends.map((f) => (
              <PersonRow key={f.username} person={f} />
            ))}
          </ul>
        </section>
      )}
      {blocked.length > 0 && (
        <section>
          <h2 className="section-title text-faint">Bloqueados</h2>
          <ul className="card flex flex-col divide-y divide-line p-0">
            {blocked.map((b) => (
              <PersonRow key={b.username} person={b}>
                <FriendActions username={b.username} displayName={b.name || `@${b.username}`} relation="blocking" requestId={null} compact />
              </PersonRow>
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
        <h2 className="section-title">
          <UserPlus className="size-4 text-accent" /> Recibidas
        </h2>
        {requests.received.length === 0 ? (
          <p className="card text-sm text-muted">No tienes solicitudes pendientes.</p>
        ) : (
          <ul className="card flex flex-col divide-y divide-line p-0">
            {requests.received.map((r) => (
              <PersonRow key={r.requestId} person={r}>
                <FriendActions
                  username={r.username}
                  displayName={r.name || `@${r.username}`}
                  relation="request_received"
                  requestId={r.requestId}
                  compact
                />
              </PersonRow>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="section-title">Enviadas</h2>
        {requests.sent.length === 0 ? (
          <p className="card text-sm text-muted">No has enviado solicitudes pendientes.</p>
        ) : (
          <ul className="card flex flex-col divide-y divide-line p-0">
            {requests.sent.map((r) => (
              <PersonRow key={r.requestId} person={r}>
                <FriendActions
                  username={r.username}
                  displayName={r.name || `@${r.username}`}
                  relation="request_sent"
                  requestId={r.requestId}
                  compact
                />
              </PersonRow>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
