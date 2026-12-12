import Link from "next/link";
import { ProgressBar } from "@/components/game/ProgressBar";
import { Avatar } from "@/components/social/Avatar";
import type { WeeklyRanking as WeeklyRankingData } from "@/server/together/ranking";
import { personLabel } from "./format";

/**
 * "Semana pasada": plan adherence of the viewer and their friends. Display only; people
 * with nothing planned or nothing done are never listed (nobody gets "0%").
 */
export function WeeklyRanking({ ranking }: { ranking: WeeklyRankingData }) {
  const entries = ranking.entries.filter((e) => e.planned > 0 && e.done > 0);
  if (entries.length < 2) {
    return <p className="card text-sm text-muted">Cuando tus amigos registren entrenos, aparecerán aquí.</p>;
  }
  return (
    <ol className="card flex flex-col divide-y divide-line p-0">
      {entries.map((e) => (
        <li key={e.person.username} className={`flex items-center gap-3 px-4 py-3 ${e.self ? "bg-brand/5" : ""}`}>
          <span className="num w-6 shrink-0 text-center text-sm font-bold text-ink-2">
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
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-medium">{e.self ? "Tú" : personLabel(e.person)}</span>
              <span className="num shrink-0 text-xs text-muted">
                {e.done}/{e.planned}
              </span>
            </div>
            <ProgressBar ratio={e.done / e.planned} className="h-1.5" color={e.done >= e.planned ? "bg-success" : "bg-brand"} />
          </div>
        </li>
      ))}
    </ol>
  );
}
