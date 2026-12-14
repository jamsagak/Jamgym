/**
 * "Tabla de posiciones" of Juntos: three MONTHLY rankings of gym visits (the current calendar
 * month in the app time zone, America/Lima). Pure: the server layer passes `today` and the
 * rows it read.
 *
 * - "amigos": the viewer and their friends (rules in ./friendsRanking).
 * - "sede": TNT-linked members whose home branch ("sede principal") is in the viewer's district
 *   (sedes are divided by district; the branch itself when TNT gives no district). A branch
 *   is always shown by its DISTRICT ("San Miguel"), never by the brand name of the gym.
 * - "global": TNT-linked members of every branch.
 *
 * Sede and global score visit days in the month; trained days break ties; equal on both →
 * same rank (1, 2, 2, 4). People who are not the viewer's friends are shown as "Javier M."
 * (or "Socio" when their stored name is really a handle, see maskedName).
 *
 * Monthly winner achievements (`ranking_month_<scope>_1:<YYYY-MM>`) go to everyone ranked #1
 * of a FINISHED month with a score of at least 1, when enough people took part. The old
 * weekly win (`ranking_week_1:<ISO week>`) is no longer awarded, but stored rows still render.
 */
import type { AchievementCandidate } from "./achievements";
import { addDays, monthRange } from "./dates";

export const RANKING_SCOPES = [
  { id: "amigos", label: "Amigos" },
  { id: "sede", label: "Tu sede" },
  { id: "global", label: "Global" },
] as const;

export type RankingScope = (typeof RANKING_SCOPES)[number]["id"];
/** The rankings of TNT-linked members (not friends). */
export type GymRankingScope = Exclude<RankingScope, "amigos">;

/** The ranking named by the `ranking` search param; anything unknown (old "semana"/"mes" links too) is "amigos". */
export function parseRankingScope(raw: string | string[] | undefined): RankingScope {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return RANKING_SCOPES.find((s) => s.id === value)?.id ?? "amigos";
}

export interface RankingMonth {
  /** First and last date of the calendar month. */
  start: string;
  end: string;
  /** `2026-12`. */
  key: string;
}

/** The calendar month containing `today`. */
export function rankingMonth(today: string): RankingMonth {
  return { ...monthRange(today), key: today.slice(0, 7) };
}

/** The calendar month before the one containing `today` (the last finished month; December before January). */
export function lastFinishedMonth(today: string): RankingMonth {
  return rankingMonth(addDays(rankingMonth(today).start, -1));
}

const MONTH_NAMES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

/** "Diciembre 2026" for `2026-12`. */
export function rankingMonthLabel(key: string): string {
  const name = MONTH_NAMES[Number(key.slice(5, 7)) - 1] ?? "";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${key.slice(0, 4)}`;
}

/** Rows listed under the podium of the sede and global rankings (top N, podium included). */
export const GYM_RANKING_TOP = 10;
/** Bars on the podium of the sede and global rankings. */
export const GYM_PODIUM_SIZE = 3;

/** Particles kept lowercase inside a district name ("San Juan de Lurigancho"). */
const DISTRICT_PARTICLES = new Set(["de", "del", "la", "las", "los", "y", "e"]);

/**
 * One canonical spelling of a district, whatever casing TNT stored for each branch: Spanish
 * title case with lowercase particles ("SAN JUAN DE LURIGANCHO" → "San Juan de Lurigancho",
 * "san miguel" → "San Miguel"). Words joined by a hyphen are capitalized each. Null when blank.
 */
export function districtLabel(district: string | null | undefined): string | null {
  const words = (district ?? "").trim().toLocaleLowerCase("es").split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const capitalize = (word: string) =>
    word
      .split("-")
      .map((part) => part.charAt(0).toLocaleUpperCase("es") + part.slice(1))
      .join("-");
  return words.map((word, i) => (i > 0 && DISTRICT_PARTICLES.has(word) ? word : capitalize(word))).join(" ");
}

/**
 * How a branch is named: its district in its canonical spelling ("San Miguel", see
 * districtLabel), or TNT's branch name when the district is unknown. Null without a branch.
 */
export function branchLabel(gym: { district: string | null; name: string | null } | null | undefined): string | null {
  return districtLabel(gym?.district) || gym?.name?.trim() || null;
}

/** Shown instead of a name when a non-friend has none. */
export const MASKED_FALLBACK_NAME = "Socio";

/**
 * Whether a stored name is really a handle and not a person's name: the email local part
 * (email-code sign-in saved it as the name when TNT gave none; `fromEmail` is computed in SQL)
 * or anything with a digit or an "@" ("analucramire3140"). Masking it would still show it.
 */
export function isHandleLikeName(name: string, fromEmail = false): boolean {
  return fromEmail || /[\p{Nd}@]/u.test(name);
}

/**
 * A non-friend's name in the sede and global rankings: the first name and the initial of the
 * next word, "Javier Martínez López" → "Javier M.". Never the username, and never a name that
 * looks like a handle (isHandleLikeName): those show MASKED_FALLBACK_NAME.
 */
export function maskedName(name: string | null | undefined, fromEmail = false): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed || isHandleLikeName(trimmed, fromEmail)) return MASKED_FALLBACK_NAME;
  const words = trimmed.split(/\s+/);
  const initial = words[1]?.match(/\p{L}/u)?.[0];
  return initial ? `${words[0]} ${initial.toLocaleUpperCase("es")}.` : words[0]!;
}

/** Shown instead of "Tú: Puesto X de Y" to a trainer: trainers never take part in rankings. */
export const TRAINER_RANKING_NOTE = "Como entrenador no participas en los rankings.";

/** "Puesto 37 de 210". */
export function placeLabel(rank: number, total: number): string {
  return `Puesto ${rank} de ${total}`;
}

/** "1 visita" / "12 visitas". */
export function visitDaysLabel(count: number): string {
  return `${count} ${count === 1 ? "visita" : "visitas"}`;
}

/**
 * The rows of a sede or global ranking: the top rows as read (already ordered and capped to
 * GYM_RANKING_TOP), split into the podium and the list, plus the viewer's row apart when they
 * are outside the top (so their position always shows).
 */
export function gymBoardRows<T extends { self: boolean }>(
  top: readonly T[],
  viewer: T | null,
  podiumSize: number = GYM_PODIUM_SIZE,
): { podium: T[]; rest: T[]; viewerOutside: T | null } {
  const shown = top.slice(0, GYM_RANKING_TOP);
  const viewerShown = shown.some((r) => r.self);
  return {
    podium: shown.slice(0, podiumSize),
    rest: shown.slice(podiumSize),
    viewerOutside: viewer && !viewerShown ? viewer : null,
  };
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

/** Weekly win of the earlier friends ranking: no longer awarded, stored rows still render. */
export const LEGACY_WEEKLY_WIN_PREFIX = "ranking_week_1:";
/** Every monthly win code starts with this. */
export const MONTHLY_WIN_PREFIX = "ranking_month_";

export const MONTHLY_WIN_PREFIXES: Record<RankingScope, string> = {
  amigos: "ranking_month_friends_1:",
  sede: "ranking_month_branch_1:",
  global: "ranking_month_global_1:",
};

/** Modest XP: one win a month at most per ranking. */
export const MONTHLY_WIN_XP: Record<RankingScope, number> = { amigos: 50, sede: 75, global: 100 };

/** People a ranking needs (viewer included) for its #1 to earn the achievement. */
export const MONTHLY_WIN_MIN_PARTICIPANTS: Record<RankingScope, number> = { amigos: 2, sede: 3, global: 3 };

/** Whether `code` is a ranking win (weekly legacy or monthly). */
export function isRankingWinCode(code: string): boolean {
  return code.startsWith(LEGACY_WEEKLY_WIN_PREFIX) || code.startsWith(MONTHLY_WIN_PREFIX);
}

/**
 * Whether the viewer's place in a FINISHED month earns the "Puesto 1" achievement: rank 1
 * (ties included), a score of at least 1, and at least MONTHLY_WIN_MIN_PARTICIPANTS people.
 */
export function earnsMonthlyWin(scope: RankingScope, place: { rank: number; score: number; participants: number } | null): boolean {
  if (!place) return false;
  return place.rank === 1 && place.score >= 1 && place.participants >= MONTHLY_WIN_MIN_PARTICIPANTS[scope];
}

/**
 * The "Puesto 1" achievement of `scope` for the month `monthKey` (`2026-11`). `branch` names the
 * viewer's branch (its district) in the sede title.
 */
export function monthlyWinAchievement(scope: RankingScope, monthKey: string, branch: string | null = null): AchievementCandidate {
  const month = rankingMonthLabel(monthKey);
  const lowerMonth = `${month.charAt(0).toLowerCase()}${month.slice(1)}`;
  const text: Record<RankingScope, { title: string; description: string }> = {
    amigos: {
      title: `Puesto 1 entre amigos · ${month}`,
      description: `Fuiste al gym más días que tus amigos en ${lowerMonth}.`,
    },
    sede: {
      title: `Puesto 1 ${branch ? `en ${branch}` : "en tu sede"} · ${month}`,
      description: `Fuiste al gym más días que los socios de tu sede en ${lowerMonth}.`,
    },
    global: {
      title: `Puesto 1 de todas las sedes · ${month}`,
      description: `Fuiste al gym más días que los socios de todas las sedes en ${lowerMonth}.`,
    },
  };
  return { code: `${MONTHLY_WIN_PREFIXES[scope]}${monthKey}`, ...text[scope], xp: MONTHLY_WIN_XP[scope], exerciseId: null };
}
