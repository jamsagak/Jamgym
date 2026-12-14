/**
 * Friends ranking ("Amigos" in the "Tabla de posiciones"): the viewer and their friends ranked
 * by GYM VISITS in the current calendar month (domain/gymRankings.ts has the month, the other
 * rankings and the monthly win). Pure: the server layer (src/server/together/ranking.ts)
 * passes the counts it read.
 *
 * Rules:
 * - Score: distinct gym-visit days (TNT door check-ins) in the month. People without a visits
 *   source (no active TNT link, or TNT off) score their distinct trained days instead.
 * - Order: score desc, then trained days desc. Equal on both → same rank (standard competition
 *   ranking 1, 2, 2, 4); inside a tie, the stable `key` (username) only orders the rows.
 * - Shown: the first FRIENDS_RANKING_TOP rows and the viewer's own row (never the whole list).
 */
import { GYM_RANKING_TOP, gymBoardRows } from "./gymRankings";

/** Bars on the podium when everyone fits (like the Samsung Health board). */
export const PODIUM_MAX_BARS = 5;
/** Bars on the podium when some people go to the list below it. */
export const PODIUM_TOP = 3;
/** Shortest bar (percent of the tallest), so a score of 0 is still visible. */
export const MIN_BAR_PERCENT = 12;

/** What a person's score counts. */
export type RankingMetric = "visits" | "workouts";

export interface RankingCandidate {
  /** Stable order inside a tie (e.g. the username); must be unique. */
  key: string;
  /** Distinct visit days, or null without a visits source (then trained days score). */
  visitDays: number | null;
  trainedDays: number;
}

export type RankedCandidate<T extends RankingCandidate> = T & { metric: RankingMetric; score: number; rank: number };

/** Score of one person (see the module rules). */
export function rankingScore(c: Pick<RankingCandidate, "visitDays" | "trainedDays">): { metric: RankingMetric; score: number } {
  return c.visitDays === null ? { metric: "workouts", score: c.trainedDays } : { metric: "visits", score: c.visitDays };
}

/** Everyone ranked (nobody removed, zeros included) with competition ranks. */
export function rankFriends<T extends RankingCandidate>(entries: readonly T[]): RankedCandidate<T>[] {
  const scored = entries.map((e) => ({ ...e, ...rankingScore(e) }));
  const compare = (a: (typeof scored)[number], b: (typeof scored)[number]) => b.score - a.score || b.trainedDays - a.trainedDays;
  scored.sort((a, b) => compare(a, b) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const result: RankedCandidate<T>[] = [];
  scored.forEach((entry, i) => {
    const prev = scored[i - 1];
    const tied = prev !== undefined && compare(prev, entry) === 0;
    result.push({ ...entry, rank: tied ? result[i - 1]!.rank : i + 1 });
  });
  return result;
}

/** Rows of the friends ranking sent to the page (podium included), like the sede and global ones. */
export const FRIENDS_RANKING_TOP = GYM_RANKING_TOP;

/**
 * Podium, list and the viewer's own row of the friends ranking. `top` is the first
 * FRIENDS_RANKING_TOP rows as ranked; `total` everyone ranked. Everyone goes on the podium when
 * they fit in PODIUM_MAX_BARS bars; otherwise the first PODIUM_TOP rows go on it, the list goes
 * down to the tenth, and the viewer's row shows apart when they are further down.
 */
export function friendsBoardRows<T extends { self: boolean }>(
  top: readonly T[],
  viewer: T | null,
  total: number,
): { podium: T[]; rest: T[]; viewerOutside: T | null } {
  return gymBoardRows(top, viewer, total <= PODIUM_MAX_BARS ? Math.min(total, top.length) : PODIUM_TOP);
}

/** Height of a bar in percent of the tallest: proportional to the score, never below MIN_BAR_PERCENT. */
export function barHeightPercent(score: number, maxScore: number): number {
  if (maxScore <= 0 || score <= 0) return MIN_BAR_PERCENT;
  return Math.max(MIN_BAR_PERCENT, Math.round((score / maxScore) * 100));
}

/** "1 visita" / "3 visitas" / "1 entrenamiento" / "0 entrenamientos". */
export function rankingCountLabel(score: number, metric: RankingMetric): string {
  const word = metric === "visits" ? "visita" : "entrenamiento";
  return `${score} ${score === 1 ? word : `${word}s`}`;
}
