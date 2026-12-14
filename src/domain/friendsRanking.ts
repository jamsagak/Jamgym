/**
 * Friends ranking ("Tabla de posición"): the viewer and their friends ranked by GYM VISITS
 * in a period (the current ISO week or the current calendar month). Pure: the server layer
 * (src/server/together/ranking.ts) passes `today` and the counts it read.
 *
 * Rules:
 * - Score: distinct gym-visit days (TNT door check-ins) in the period. People without a visits
 *   source (no active TNT link, or TNT off) score their distinct trained days instead.
 * - Order: score desc, then trained days desc. Equal on both → same rank (standard competition
 *   ranking 1, 2, 2, 4); inside a tie, the stable `key` (username) only orders the rows.
 * - "Puesto 1 de la semana": everyone ranked #1 of a FINISHED week, when at least two people
 *   took part and the winner's score is at least 1 (`ranking_week_1:<ISO week>`).
 */
import type { AchievementCandidate } from "./achievements";
import { addDays, isoWeekKey, isoWeekRange, monthRange } from "./dates";

export const RANKING_PERIODS = [
  { id: "semana", label: "Semana" },
  { id: "mes", label: "Mes" },
] as const;

export type RankingPeriod = (typeof RANKING_PERIODS)[number]["id"];

/** XP of a `ranking_week_1:<week>` achievement. */
export const RANKING_WIN_XP = 50;
export const RANKING_WIN_PREFIX = "ranking_week_1:";
/** Bars on the podium when everyone fits (like the Samsung Health board). */
export const PODIUM_MAX_BARS = 5;
/** Bars on the podium when some people go to the list below it. */
export const PODIUM_TOP = 3;
/** Shortest bar (percent of the tallest), so a score of 0 is still visible. */
export const MIN_BAR_PERCENT = 12;

/** The period named by the `ranking` search param; anything unknown is the week. */
export function parseRankingPeriod(raw: string | string[] | undefined): RankingPeriod {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return RANKING_PERIODS.find((p) => p.id === value)?.id ?? "semana";
}

export interface RankingRange {
  start: string;
  end: string;
  /** `2026-W50` for a week, `2026-12` for a month. */
  key: string;
}

/** Dates of `period` containing `today` (the current week or the current month). */
export function rankingPeriodRange(period: RankingPeriod, today: string): RankingRange {
  if (period === "mes") return { ...monthRange(today), key: today.slice(0, 7) };
  const week = isoWeekRange(today);
  return { ...week, key: isoWeekKey(week.start) };
}

/** The ISO week before the one containing `today` (the last finished week). */
export function lastFinishedWeek(today: string): RankingRange {
  const week = isoWeekRange(addDays(isoWeekRange(today).start, -7));
  return { ...week, key: isoWeekKey(week.start) };
}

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

/**
 * Whether the ranking of a finished week earns `self` the "Puesto 1" achievement: rank 1
 * (ties included), at least two people, and a score of at least 1.
 */
export function earnsWeeklyWin(ranked: readonly { rank: number; score: number; self: boolean }[]): boolean {
  if (ranked.length < 2) return false;
  const me = ranked.find((e) => e.self);
  return me !== undefined && me.rank === 1 && me.score >= 1;
}

/** Week number of an ISO week key (`2026-W53` → 53). */
export function weekNumber(weekKey: string): number {
  return Number(weekKey.slice(weekKey.indexOf("W") + 1));
}

/** The "Puesto 1 de la semana" achievement of the ISO week `weekKey` (e.g. `2026-W50`). */
export function weeklyWinAchievement(weekKey: string): AchievementCandidate {
  return {
    code: `${RANKING_WIN_PREFIX}${weekKey}`,
    title: `Puesto 1 · semana ${weekNumber(weekKey)}`,
    description: "Quedaste en el puesto 1 de la tabla con tus amigos.",
    xp: RANKING_WIN_XP,
    exerciseId: null,
  };
}

/**
 * Podium and list: everyone on the podium when they fit in PODIUM_MAX_BARS bars, otherwise
 * the first PODIUM_TOP rows on the podium and the rest in the list.
 */
export function splitPodium<T>(entries: readonly T[]): { podium: T[]; rest: T[] } {
  const cut = entries.length <= PODIUM_MAX_BARS ? entries.length : PODIUM_TOP;
  return { podium: entries.slice(0, cut), rest: entries.slice(cut) };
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
