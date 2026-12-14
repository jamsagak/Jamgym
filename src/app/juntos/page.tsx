import { CalendarDays, Flag, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/social/Avatar";
import { ChallengeCard } from "@/components/together/ChallengeCard";
import { hasRanking } from "@/components/together/FriendsRanking";
import { InviteList, type InviteListKind } from "@/components/together/InviteList";
import { JuntosFriendsTab } from "@/components/together/JuntosFriendsTab";
import { FRIENDS_PREVIEW, REQUESTS_PREVIEW } from "@/components/together/juntosFriendsPreview";
import { friendStatusText, JUNTOS_TABS, parseJuntosTab, type JuntosTab } from "@/components/together/juntosTabs";
import { MyWeekProgress } from "@/components/together/MyWeekProgress";
import { RankingSection } from "@/components/together/RankingSection";
import { EmptyState } from "@/components/ui/EmptyState";
import { preloadTabTopBar, TabTopBar } from "@/components/nav/TabTopBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { parseRankingScope } from "@/domain/gymRankings";
import { today } from "@/server/clock";
import { getFriendsTrainingToday, type FriendTrainingToday } from "@/server/social/activity";
import { getFriendCounts, listFriends, listReceivedFriendRequests } from "@/server/social/friends";
import { listChallenges } from "@/server/together/challenges";
import { listTrainingInvites, type InviteLists } from "@/server/together/invites";
import { getGymRanking, getGymRankingAccess } from "@/server/together/gymRankings";
import { claimLastMonthRankingWins, getFriendsRanking, getMyWeekProgress } from "@/server/together/ranking";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrenar juntos" };

const NAV = [
  { key: "sesiones", href: "#sesiones", label: "Sesiones" },
  { key: "hoy", href: "#hoy", label: "Hoy" },
  { key: "ranking", href: "#ranking", label: "Ranking" },
  { key: "retos", href: "#retos", label: "Retos" },
];

const INVITE_GROUPS: { kind: InviteListKind; title: string }[] = [
  { kind: "received", title: "Te invitaron" },
  { kind: "upcoming", title: "Próximas" },
  { kind: "sent", title: "Enviadas" },
  { kind: "recent", title: "Recientes" },
];

const STEPS = ["Invita", "Entrenen", "Suban en el ranking"];

export default async function TrainTogetherPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; ranking?: string | string[] }>;
}) {
  const user = await requireUser();
  preloadTabTopBar(user.id);
  const params = await searchParams;
  const tab = parseJuntosTab(params.tab);
  const requestedScope = parseRankingScope(params.ranking);
  const date = today();

  if (tab === "amigos") {
    // A preview: capped rows plus the totals; the full lists live in /amigos.
    const [counts, byUsername, received, friendsToday] = await Promise.all([
      getFriendCounts(user.id),
      listFriends(user.id, { limit: 2 * FRIENDS_PREVIEW }),
      listReceivedFriendRequests(user.id, { limit: REQUESTS_PREVIEW }),
      getFriendsTrainingToday(user.id, date, FRIENDS_PREVIEW),
    ]);
    return (
      <main className="flex flex-col gap-8">
        <TabTopBar />
        <Header tab={tab} pendingRequests={counts.pendingReceived} />
        <JuntosFriendsTab
          friendCount={counts.friends}
          pendingReceived={counts.pendingReceived}
          received={received}
          byUsername={byUsername}
          today={friendsToday}
        />
      </main>
    );
  }

  const rankingAccess = await getGymRankingAccess(user.id);
  // With the TNT integration off only the friends ranking exists.
  const rankingScope = rankingAccess.tnt === "disabled" ? "amigos" : requestedScope;
  const [counts, invites, friendsToday, myWeek, ranking, gymRanking, challenges] = await Promise.all([
    getFriendCounts(user.id),
    listTrainingInvites(user.id),
    getFriendsTrainingToday(user.id, date, 50),
    getMyWeekProgress(user.id, date),
    getFriendsRanking(user.id, date),
    rankingScope === "amigos" ? null : getGymRanking(user.id, rankingScope, date, undefined, rankingAccess),
    listChallenges(user.id),
    // Monthly "Puesto 1" (amigos, sede, global) of last month, awarded lazily when the viewer
    // opens Juntos. Best effort: a failed award never takes the page down (the next visit retries).
    claimLastMonthRankingWins(user.id, date).catch((error: unknown) => {
      console.error("[juntos] monthly ranking award failed", error);
      return [];
    }),
  ]);

  const hasSessions = INVITE_GROUPS.some((g) => invites[g.kind].length > 0);
  const hasToday = friendsToday.length > 0;
  const hasRankingEntries = hasRanking(ranking);
  const hasChallenges = challenges.length > 0;
  // Nothing going on yet: one invitation instead of three empty cards.
  const consolidated = counts.friends === 0 || (!hasSessions && !hasRankingEntries && !hasChallenges);
  // TNT-linked members always have the sede and global tables, even before adding friends.
  const showGymTables = rankingAccess.tnt === "linked";
  const rankingSection = (
    <RankingSection scope={rankingScope} tab={params.tab} access={rankingAccess} friends={ranking} gym={gymRanking} />
  );
  const sectionsWithContent = [hasSessions, hasToday, hasRankingEntries, hasChallenges].filter(Boolean).length;

  return (
    <main className="flex flex-col gap-8">
      <TabTopBar />
      <Header tab={tab} pendingRequests={counts.pendingReceived} />

      {counts.friends > 0 && <MyWeekProgress progress={myWeek} today={date} />}

      {consolidated ? (
        <>
          {counts.friends > 0 && hasToday && <TodaySection friends={friendsToday} />}
          <section className="card flex flex-col">
            <EmptyState
              icon={Users}
              title="Entrena con tus amigos"
              body="Invita a alguien, compitan en la tabla de visitas al gym y creen retos."
              action={
                <Link href="/juntos?tab=amigos" className="btn-primary">
                  <UserPlus className="size-5" strokeWidth={1.75} /> {counts.friends === 0 ? "Agregar amigos" : "Invitar a un amigo"}
                </Link>
              }
            />
            <ol className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-hairline pt-4">
              {STEPS.map((step, i) => (
                <li key={step} className="t-meta flex items-center gap-1.5 text-ink-2">
                  <span className="num flex size-5 items-center justify-center rounded-full bg-brand-tint text-xs text-accent-soft">{i + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
          </section>
          {showGymTables && rankingSection}
        </>
      ) : (
        <>
          {sectionsWithContent >= 2 && <SegmentedControl items={NAV} active="sesiones" label="Secciones de entrenar juntos" />}

          <SessionsSection invites={invites} today={date} />
          <TodaySection friends={friendsToday} />

          {rankingSection}

          <section id="retos" className="scroll-mt-4">
            <SectionHeader title="Retos" />
            {challenges.length === 0 ? (
              <div className="card">
                <EmptyState
                  icon={Flag}
                  title="Sin retos"
                  body="Reta a un amigo desde su perfil: cada uno cumple su propio plan durante 2 o 4 semanas seguidas."
                  compact
                />
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {challenges.map((c) => (
                  <ChallengeCard key={c.id} challenge={c} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}

/** Title plus the "Entrenar" / "Amigos" tabs (links, so each tab is linkable and server-rendered). */
function Header({ tab, pendingRequests }: { tab: JuntosTab; pendingRequests: number }) {
  return (
    <div>
      <PageHeader title="Entrenar juntos" />
      <SegmentedControl
        label="Pestañas de entrenar juntos"
        active={tab}
        items={JUNTOS_TABS.map((t) => ({
          key: t.id,
          label: t.label,
          href: t.href,
          count: t.id === "amigos" ? pendingRequests : undefined,
        }))}
      />
    </div>
  );
}

function SessionsSection({ invites, today }: { invites: InviteLists; today: string }) {
  const empty = INVITE_GROUPS.every((g) => invites[g.kind].length === 0);
  return (
    <section id="sesiones" className="scroll-mt-4">
      <SectionHeader title="Sesiones" />
      {empty ? (
        <div className="card">
          <EmptyState
            icon={CalendarDays}
            title="Sin sesiones"
            body="No tienes sesiones acordadas. Entra al perfil de un amigo y toca «Invitar a entrenar»."
            action={
              <Link href="/juntos?tab=amigos" className="btn-secondary btn-sm">
                Ver amigos
              </Link>
            }
            compact
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {INVITE_GROUPS.filter((g) => invites[g.kind].length > 0).map((g) => (
            <div key={g.kind} className="flex flex-col gap-2">
              <p className="t-eyebrow">{g.title}</p>
              <InviteList kind={g.kind} invites={invites[g.kind]} today={today} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** First name for the avatar strip, falling back to "@usuario". */
function shortName(f: FriendTrainingToday): string {
  return f.name?.trim().split(/\s+/)[0] || `@${f.username}`;
}

/** "Quién entrena hoy" (server-rendered: FriendTrainingToday keeps user ids and never reaches the client). */
function TodaySection({ friends }: { friends: FriendTrainingToday[] }) {
  const anyTrained = friends.some((f) => f.trained);
  return (
    <section id="hoy" className="scroll-mt-4">
      <SectionHeader title="Quién entrena hoy" />
      {friends.length === 0 ? (
        <p className="card-quiet t-meta">Por ahora, ninguno de tus amigos entrena hoy.</p>
      ) : (
        <>
          <ul className="relative no-scrollbar fade-x -mx-4 flex gap-3 overflow-x-auto px-4 pt-1 pb-1">
            {friends.map((f) => (
              <li key={f.username} className="shrink-0">
                <Link
                  href={`/amigos/${f.username}`}
                  title={friendStatusText(f) || undefined}
                  className="flex w-16 flex-col items-center gap-1.5 rounded-control py-1 text-center transition duration-(--dur-fast) active:scale-95 motion-reduce:active:scale-100"
                >
                  <Avatar name={f.name} username={f.username} image={f.image} size="story" ring={f.trained ? "success" : undefined} />
                  <span className="t-meta w-16 truncate text-ink-2">{shortName(f)}</span>
                  {f.sessionTime ? (
                    <span className="chip num h-5 px-1.5">{f.sessionTime}</span>
                  ) : !f.trained && f.dayTitle ? (
                    <span className="t-meta w-16 truncate" aria-hidden="true">
                      {f.dayTitle}
                    </span>
                  ) : null}
                  {friendStatusText(f) && <span className="sr-only">, {friendStatusText(f)}</span>}
                </Link>
              </li>
            ))}
          </ul>
          {anyTrained && (
            <p className="t-meta mt-2 flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-success" aria-hidden="true" /> Con anillo verde: ya entrenó hoy
            </p>
          )}
        </>
      )}
    </section>
  );
}
