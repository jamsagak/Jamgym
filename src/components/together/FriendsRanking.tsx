import { Trophy, UserPlus } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { friendsBoardRows, rankingCountLabel } from "@/domain/friendsRanking";
import { placeLabel, TRAINER_RANKING_NOTE } from "@/domain/gymRankings";
import type { FriendsRanking as FriendsRankingData, RankingEntry } from "@/server/together/ranking";
import { personLabel, shortPersonLabel } from "./format";
import { RankingList, RankingPodium, ViewerOutsideRow, type BoardRow } from "./RankingBoard";

/** A ranking needs at least two people to compare. */
export function hasRanking(ranking: FriendsRankingData): boolean {
  return ranking.total >= 2;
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
 * in the current month, like the sede and global ones: a podium of bars (every person when they
 * fit in five, otherwise the top three), the list down to the tenth, and the viewer's own row
 * below it when they are further down ("Puesto 37 de 150"). The viewer's row says "Tú" and is
 * highlighted. A trainer sees their friends ranked with a note instead of a row of their own.
 */
export function FriendsRanking({ ranking, monthLabel }: { ranking: FriendsRankingData; monthLabel: string }) {
  if (!hasRanking(ranking)) {
    return (
      <EmptyState
        icon={Trophy}
        title="Aún sin ranking"
        body={
          ranking.viewerIsTrainer
            ? `Aparece cuando al menos dos de tus amigos comparten su rutina y sus entrenos. ${TRAINER_RANKING_NOTE}`
            : "Aparece cuando tienes al menos un amigo que comparta su rutina y sus entrenos."
        }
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
  const viewer = ranking.viewer ? toRow(ranking.viewer) : null;
  const { podium, rest, viewerOutside } = friendsBoardRows(rows, viewer, ranking.total);
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <>
      {ranking.viewerIsTrainer ? (
        <p className="t-meta px-1">{TRAINER_RANKING_NOTE}</p>
      ) : (
        ranking.viewer && (
          <p className="t-meta px-1">
            Tú: <span className="font-semibold text-ink">{placeLabel(ranking.viewer.rank, ranking.total)}</span>
          </p>
        )
      )}
      <RankingPodium rows={podium} max={max} label={`Podio de amigos: ${monthLabel}`} />
      {rest.length > 0 && <RankingList rows={rest} label="Resto del ranking de amigos" />}
      {viewerOutside && <ViewerOutsideRow row={viewerOutside} />}
    </>
  );
}
