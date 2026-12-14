import Link from "next/link";
import { Avatar } from "@/components/social/Avatar";
import { barHeightPercent } from "@/domain/friendsRanking";

/**
 * One row of a "Tabla de posiciones" ranking, already shaped for display (no internal ids).
 * `href` is null for the viewer and for people shown with a masked name.
 */
export interface BoardRow {
  key: string;
  rank: number;
  count: number;
  /** "3 visitas" / "1 entrenamiento". */
  countLabel: string;
  self: boolean;
  /** Full name in the list ("Tú" for the viewer). */
  label: string;
  /** Short name on the podium bars ("Tú" for the viewer). */
  shortLabel: string;
  href: string | null;
  avatar: { name: string | null; seed: string; image: string | null };
  /** A second line in the list (the branch district in the global ranking). */
  detail?: string | null;
}

/** "visitas" / "entrenamientos" under a podium count. */
const unitWord = (row: BoardRow) => row.countLabel.split(" ").slice(1).join(" ");

function RowAvatar({ row, ring }: { row: BoardRow; ring?: boolean }) {
  const avatar = <Avatar name={row.avatar.name} username={row.avatar.seed} image={row.avatar.image} size="sm" ring={ring ? "brand" : undefined} />;
  if (!row.href) return avatar;
  return (
    <Link href={row.href} className="shrink-0" aria-hidden="true" tabIndex={-1}>
      {avatar}
    </Link>
  );
}

/**
 * Podium of bars (like the Samsung Health board): height proportional to the count, the rank
 * inside the bar, the viewer's bar in brand red. `max` is the tallest count of the whole board.
 */
export function RankingPodium({ rows, max, label }: { rows: readonly BoardRow[]; max: number; label: string }) {
  return (
    <ol aria-label={label} className="flex items-end justify-center gap-2 px-1">
      {rows.map((row) => (
        <li key={row.key} className="flex min-w-0 flex-1 basis-0 flex-col items-center gap-1.5">
          <span className="sr-only">Puesto {row.rank}: </span>
          <RowAvatar row={row} ring={row.self} />
          {row.href ? (
            <Link href={row.href} className="t-meta block w-full truncate text-center text-ink-2 hover:underline">
              {row.shortLabel}
            </Link>
          ) : (
            <span className={`t-meta block w-full truncate text-center ${row.self ? "font-semibold text-ink" : "text-ink-2"}`}>{row.shortLabel}</span>
          )}
          <span className="sr-only">, {row.countLabel}</span>
          <div aria-hidden="true" className="flex w-full flex-col items-center gap-1">
            <span className="flex flex-col items-center leading-none">
              <span className="num-display text-lg text-ink">{row.count}</span>
              <span className="text-[11px] text-muted">{unitWord(row)}</span>
            </span>
            <div className="flex h-32 w-full items-end justify-center">
              <div
                className={`flex w-full max-w-14 items-end justify-center rounded-t-control pb-1.5 ${
                  row.self ? "bg-brand text-on-brand" : "bg-track-brand text-ink-2"
                }`}
                // Never shorter than its rank number, so a count of 0 still shows a bar.
                style={{ height: `max(2.25rem, ${barHeightPercent(row.count, max)}%)` }}
              >
                <span className="num-display text-lg leading-none">{row.rank}</span>
              </div>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One list row: rank, avatar, name (and detail), count. The viewer's row is highlighted. */
export function RankingListItem({ row }: { row: BoardRow }) {
  return (
    <li className={`flex min-h-12 items-center gap-3 rounded-control px-2 py-1.5 ${row.self ? "bg-brand/8 ring-1 ring-brand/30" : ""}`}>
      <span className="num-display w-7 shrink-0 text-center text-lg leading-none text-muted">
        <span aria-hidden="true">{row.rank}</span>
        <span className="sr-only">Puesto {row.rank}</span>
      </span>
      <RowAvatar row={row} />
      <span className="flex min-w-0 flex-1 flex-col">
        {row.href ? (
          <Link href={row.href} className="truncate text-[15px] font-semibold text-ink hover:underline">
            {row.label}
          </Link>
        ) : (
          <span className="truncate text-[15px] font-semibold text-ink">{row.label}</span>
        )}
        {row.detail && <span className="t-meta truncate">{row.detail}</span>}
      </span>
      <span className="num shrink-0 text-meta text-ink-2">{row.countLabel}</span>
    </li>
  );
}

/** The rows under the podium. */
export function RankingList({ rows, label }: { rows: readonly BoardRow[]; label: string }) {
  return (
    <ol aria-label={label} className="flex flex-col gap-1 border-t border-hairline pt-3">
      {rows.map((row) => (
        <RankingListItem key={row.key} row={row} />
      ))}
    </ol>
  );
}

/** The viewer's own row apart, after "⋯", when they are below the rows shown. */
export function ViewerOutsideRow({ row }: { row: BoardRow }) {
  return (
    <ol aria-label="Tu puesto" className="flex flex-col gap-1">
      <li aria-hidden="true" className="t-meta text-center leading-none">
        ⋯
      </li>
      <RankingListItem row={row} />
    </ol>
  );
}
