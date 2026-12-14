import { Trophy, UserPlus } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/social/Avatar";
import { EmptyState } from "@/components/ui/EmptyState";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { barHeightPercent, RANKING_PERIODS, rankingCountLabel, splitPodium } from "@/domain/friendsRanking";
import type { FriendsRanking as FriendsRankingData, RankingEntry } from "@/server/together/ranking";
import { personLabel, rankingPeriodLabel, shortPersonLabel } from "./format";
import { rankingPeriodHref } from "./juntosTabs";

/** A ranking needs at least two people to compare. */
export function hasRanking(ranking: FriendsRankingData): boolean {
  return ranking.entries.length >= 2;
}

/** "visitas" / "entrenamientos" under a podium count. */
const unitWord = (e: RankingEntry) => rankingCountLabel(e.count, e.metric).split(" ")[1];

/**
 * "Tabla de posición": the viewer and their friends by gym visits (or trained days without
 * TNT) in the current week or month. A podium of bars (every person when they fit in five,
 * otherwise the top three) and a list for the rest. The viewer's row says "Tú" and is
 * highlighted. Display only; `tab` keeps the page's tab param in the period links.
 */
export function FriendsRanking({ ranking, tab }: { ranking: FriendsRankingData; tab?: string | string[] }) {
  const periods = (
    <SegmentedControl
      label="Periodo del ranking"
      active={ranking.period}
      items={RANKING_PERIODS.map((p) => ({ key: p.id, label: p.label, href: rankingPeriodHref(p.id, tab) }))}
    />
  );

  if (!hasRanking(ranking)) {
    return (
      <div className="card flex flex-col gap-2">
        {periods}
        <EmptyState
          icon={Trophy}
          title="Aún sin ranking"
          body="Aparece cuando tienes al menos un amigo que comparta su rutina y sus entrenos."
          action={
            <Link href="/juntos?tab=amigos" className="btn-secondary btn-sm">
              <UserPlus className="size-4" strokeWidth={1.75} aria-hidden="true" /> Invitar amigos
            </Link>
          }
          compact
        />
      </div>
    );
  }

  const { podium, rest } = splitPodium(ranking.entries);
  const max = Math.max(...ranking.entries.map((e) => e.count));
  const periodText = rankingPeriodLabel(ranking.period, ranking.start, ranking.end);

  return (
    <div className="card flex flex-col gap-4 p-3">
      {periods}
      <p className="t-eyebrow px-1">{periodText}</p>

      <ol aria-label={`Podio: ${periodText}`} className="flex items-end justify-center gap-2 px-1">
        {podium.map((e) => (
          <li key={e.person.username} className="flex min-w-0 flex-1 basis-0 flex-col items-center gap-1.5">
            <span className="sr-only">Puesto {e.rank}: </span>
            {e.self ? (
              <Avatar name={e.person.name} username={e.person.username} image={e.person.image} size="sm" ring="brand" />
            ) : (
              <Link href={`/amigos/${e.person.username}`} aria-hidden="true" tabIndex={-1}>
                <Avatar name={e.person.name} username={e.person.username} image={e.person.image} size="sm" />
              </Link>
            )}
            {e.self ? (
              <span className="t-meta block w-full truncate text-center font-semibold text-ink">Tú</span>
            ) : (
              <Link href={`/amigos/${e.person.username}`} className="t-meta block w-full truncate text-center text-ink-2 hover:underline">
                {shortPersonLabel(e.person)}
              </Link>
            )}
            <span className="sr-only">, {rankingCountLabel(e.count, e.metric)}</span>
            <div aria-hidden="true" className="flex w-full flex-col items-center gap-1">
              <span className="flex flex-col items-center leading-none">
                <span className="num-display text-lg text-ink">{e.count}</span>
                <span className="text-[11px] text-muted">{unitWord(e)}</span>
              </span>
              <div className="flex h-32 w-full items-end justify-center">
                <div
                  className={`flex w-full max-w-14 items-end justify-center rounded-t-control pb-1.5 ${
                    e.self ? "bg-brand text-on-brand" : "bg-track-brand text-ink-2"
                  }`}
                  // Never shorter than its rank number, so a score of 0 still shows a bar.
                  style={{ height: `max(2.25rem, ${barHeightPercent(e.count, max)}%)` }}
                >
                  <span className="num-display text-lg leading-none">{e.rank}</span>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>

      {rest.length > 0 && (
        <ol aria-label="Resto del ranking" className="flex flex-col gap-1 border-t border-hairline pt-3">
          {rest.map((e) => (
            <li
              key={e.person.username}
              className={`flex min-h-12 items-center gap-3 rounded-control px-2 py-1.5 ${e.self ? "bg-brand/8 ring-1 ring-brand/30" : ""}`}
            >
              <span className="num-display w-6 shrink-0 text-center text-lg leading-none text-muted">
                <span aria-hidden="true">{e.rank}</span>
                <span className="sr-only">Puesto {e.rank}</span>
              </span>
              {e.self ? (
                <Avatar name={e.person.name} username={e.person.username} image={e.person.image} size="sm" />
              ) : (
                <Link href={`/amigos/${e.person.username}`} className="shrink-0" aria-hidden="true" tabIndex={-1}>
                  <Avatar name={e.person.name} username={e.person.username} image={e.person.image} size="sm" />
                </Link>
              )}
              {e.self ? (
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">Tú</span>
              ) : (
                <Link href={`/amigos/${e.person.username}`} className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink hover:underline">
                  {personLabel(e.person)}
                </Link>
              )}
              <span className="num shrink-0 text-meta text-ink-2">{rankingCountLabel(e.count, e.metric)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
