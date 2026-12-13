import { Trophy } from "lucide-react";
import Link from "next/link";
import { ProgressBar } from "@/components/game/ProgressBar";
import { Avatar } from "@/components/social/Avatar";
import { EmptyState } from "@/components/ui/EmptyState";
import type { WeeklyRanking as WeeklyRankingData } from "@/server/together/ranking";
import { personLabel } from "./format";

/** People worth listing: nothing planned or nothing done is never shown (nobody gets "0%"). */
export function rankedEntries(ranking: WeeklyRankingData) {
  return ranking.entries.filter((e) => e.planned > 0 && e.done > 0);
}

/** A ranking needs at least two people to compare. */
export function hasRanking(ranking: WeeklyRankingData): boolean {
  return rankedEntries(ranking).length >= 2;
}

/**
 * "Semana pasada": plan adherence of the viewer and their friends. Display only; people
 * with nothing planned or nothing done are never listed (nobody gets "0%").
 */
export function WeeklyRanking({ ranking }: { ranking: WeeklyRankingData }) {
  const entries = rankedEntries(ranking);
  if (entries.length < 2) {
    return (
      <div className="card">
        <EmptyState
          icon={Trophy}
          title="Aún sin ranking"
          body="Cada lunes se publica el ranking de la semana pasada. Aparece cuando tú y al menos un amigo que comparta su rutina y sus entrenos hayan entrenado esa semana."
          compact
        />
      </div>
    );
  }
  return (
    <div className="card flex flex-col gap-1 p-2">
      <p className="t-eyebrow px-2 pt-1 pb-1.5">Semana pasada</p>
      <ol className="flex flex-col gap-1">
        {entries.map((e) => (
          <li
            key={e.person.username}
            className={`flex min-h-14 items-center gap-3 rounded-control px-2 py-2 ${e.self ? "bg-brand/8 ring-1 ring-brand/30" : ""}`}
          >
            <span className={`num-display w-6 shrink-0 text-center text-lg leading-none ${e.rank <= 3 ? "text-reward" : "text-muted"}`}>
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
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                {e.self ? (
                  <span className="truncate text-[15px] font-semibold text-ink">Tú</span>
                ) : (
                  <Link href={`/amigos/${e.person.username}`} className="truncate text-[15px] font-semibold text-ink hover:underline">
                    {personLabel(e.person)}
                  </Link>
                )}
                <span className="num shrink-0 text-meta text-ink-2">
                  {e.done}/{e.planned}
                </span>
              </div>
              <ProgressBar ratio={e.done / e.planned} className="h-1" color={e.done >= e.planned ? "bg-success" : undefined} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
