import { CalendarDays, CheckCircle2, Flag, Handshake, Search, Trophy, Users } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/social/Avatar";
import { ChallengeCard } from "@/components/together/ChallengeCard";
import { InviteList, type InviteListKind } from "@/components/together/InviteList";
import { MyWeekProgress } from "@/components/together/MyWeekProgress";
import { WeeklyRanking } from "@/components/together/WeeklyRanking";
import { BackButton } from "@/components/ui/BackButton";
import { today } from "@/server/clock";
import { getFriendsTrainingToday, type FriendTrainingToday } from "@/server/social/activity";
import { getFriendCounts } from "@/server/social/friends";
import { listChallenges } from "@/server/together/challenges";
import { listTrainingInvites, type InviteLists } from "@/server/together/invites";
import { getMyWeekProgress, getWeeklyRanking } from "@/server/together/ranking";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrenar juntos" };

const NAV = [
  { href: "#sesiones", label: "Sesiones" },
  { href: "#hoy", label: "Hoy" },
  { href: "#ranking", label: "Ranking" },
  { href: "#retos", label: "Retos" },
] as const;

const INVITE_GROUPS: { kind: InviteListKind; title: string }[] = [
  { kind: "received", title: "Te invitaron" },
  { kind: "upcoming", title: "Próximas" },
  { kind: "sent", title: "Enviadas" },
  { kind: "recent", title: "Recientes" },
];

export default async function TrainTogetherPage() {
  const user = await requireUser();
  const date = today();
  const [counts, invites, friendsToday, myWeek, ranking, challenges] = await Promise.all([
    getFriendCounts(user.id),
    listTrainingInvites(user.id),
    getFriendsTrainingToday(user.id, date, 50),
    getMyWeekProgress(user.id, date),
    getWeeklyRanking(user.id),
    listChallenges(user.id),
  ]);

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-2">
        <BackButton fallback="/perfil" />
        <h1 className="text-2xl font-bold">Entrenar juntos</h1>
      </header>

      {counts.friends === 0 ? (
        <section className="card flex flex-col items-center gap-3 py-8 text-center">
          <Handshake className="size-10 text-accent/60" aria-hidden="true" />
          <p className="text-sm text-muted">Invita a tus amigos a entrenar, compara tu semana con la suya y rétalos a cumplir su plan.</p>
          <Link href="/amigos?tab=buscar" className="btn-primary w-full">
            <Search className="size-4" /> Añade amigos para entrenar juntos
          </Link>
        </section>
      ) : (
        <>
          <nav aria-label="Secciones de entrenar juntos" className="grid grid-cols-4 gap-1 rounded-2xl border border-line bg-surface/70 p-1">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="rounded-xl px-1 py-2 text-center text-xs font-semibold text-muted hover:text-ink">
                {n.label}
              </a>
            ))}
          </nav>

          <SessionsSection invites={invites} today={date} />
          <TodaySection friends={friendsToday} />

          <section id="ranking" className="flex scroll-mt-4 flex-col gap-2">
            <h2 className="section-title mb-0">
              <Trophy className="size-4 text-amber-300" /> Ranking semanal
            </h2>
            <p className="text-xs text-muted">Cuenta sesiones hechas frente a las planeadas en tu rutina. No importa cuánto peso levantes.</p>
            <MyWeekProgress progress={myWeek} />
            <p className="label mt-2">Semana pasada</p>
            <WeeklyRanking ranking={ranking} />
          </section>

          <section id="retos" className="flex scroll-mt-4 flex-col gap-2">
            <h2 className="section-title mb-0">
              <Flag className="size-4 text-accent" /> Retos
            </h2>
            {challenges.length === 0 ? (
              <p className="card text-sm text-muted">
                Reta a un amigo desde su perfil: cada uno cumple su propio plan durante 2 o 4 semanas seguidas.
              </p>
            ) : (
              challenges.map((c) => <ChallengeCard key={c.id} challenge={c} />)
            )}
          </section>
        </>
      )}
    </main>
  );
}

function SessionsSection({ invites, today }: { invites: InviteLists; today: string }) {
  const empty = INVITE_GROUPS.every((g) => invites[g.kind].length === 0);
  return (
    <section id="sesiones" className="flex scroll-mt-4 flex-col gap-2">
      <h2 className="section-title mb-0">
        <CalendarDays className="size-4 text-accent" /> Sesiones
      </h2>
      {empty ? (
        <p className="card text-sm text-muted">
          No tienes sesiones acordadas. Entra al perfil de un amigo y toca «Invitar a entrenar».{" "}
          <Link href="/amigos" className="text-accent hover:underline">
            Ver amigos
          </Link>
        </p>
      ) : (
        INVITE_GROUPS.filter((g) => invites[g.kind].length > 0).map((g) => (
          <div key={g.kind} className="flex flex-col gap-2">
            <p className="label">{g.title}</p>
            <InviteList kind={g.kind} invites={invites[g.kind]} today={today} />
          </div>
        ))
      )}
    </section>
  );
}

/** "Quién entrena hoy" (server-rendered: FriendTrainingToday keeps user ids and never reaches the client). */
function TodaySection({ friends }: { friends: FriendTrainingToday[] }) {
  return (
    <section id="hoy" className="flex scroll-mt-4 flex-col gap-2">
      <h2 className="section-title mb-0">
        <Users className="size-4 text-accent" /> Quién entrena hoy
      </h2>
      {friends.length === 0 ? (
        <p className="card text-sm text-muted">Por ahora, ninguno de tus amigos entrena hoy.</p>
      ) : (
        <ul className="card flex flex-col divide-y divide-line p-0">
          {friends.map((f) => (
            <li key={f.username}>
              <Link href={`/amigos/${f.username}`} className="flex items-center gap-3 px-4 py-3 hover:bg-raised/40">
                <Avatar name={f.name} username={f.username} image={f.image} size="sm" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{f.name || `@${f.username}`}</span>
                  {f.sessionTime ? (
                    <span className="truncate text-xs text-accent-soft">Entrenan juntos a las {f.sessionTime}</span>
                  ) : (
                    f.dayTitle && <span className="truncate text-xs text-muted">Toca: {f.dayTitle}</span>
                  )}
                </span>
                {f.trained && (
                  <span className="chip shrink-0 text-success">
                    <CheckCircle2 className="size-3" /> Ya entrenó
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
