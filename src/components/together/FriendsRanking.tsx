import { Trophy, UserPlus } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { rankingCountLabel, splitPodium } from "@/domain/friendsRanking";
import type { FriendsRanking as FriendsRankingData, RankingEntry } from "@/server/together/ranking";
import { personLabel, shortPersonLabel } from "./format";
import { RankingList, RankingPodium, type BoardRow } from "./RankingBoard";

/** A ranking needs at least two people to compare. */
export function hasRanking(ranking: FriendsRankingData): boolean {
  return ranking.entries.length >= 2;
}

function toRow(e: RankingEntry): BoardRow {
  return {
    key: e.person.username,
    rank: e.rank,
    count: e.count,
    countLabel: rankingCountLabel(e.count, e.metric),
    self: e.self,
    label: e.self ? "Tú" : personLabel(e.person),
    shortLabel: e.self ? "Tú" : shortPersonLabel(e.person),
    href: e.self ? null : `/amigos/${e.person.username}`,
    avatar: { name: e.person.name, seed: e.person.username, image: e.person.image },
  };
}

/**
 * "Amigos" ranking: the viewer and their friends by gym visits (or trained days without TNT)
 * in the current month. A podium of bars (every person when they fit in five, otherwise the
 * top three) and a list for the rest. The viewer's row says "Tú" and is highlighted.
 */
export function FriendsRanking({ ranking, monthLabel }: { ranking: FriendsRankingData; monthLabel: string }) {
  if (!hasRanking(ranking)) {
    return (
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
    );
  }

  const rows = ranking.entries.map(toRow);
  const { podium, rest } = splitPodium(rows);
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <>
      <RankingPodium rows={podium} max={max} label={`Podio de amigos: ${monthLabel}`} />
      {rest.length > 0 && <RankingList rows={rest} label="Resto del ranking de amigos" />}
    </>
  );
}
