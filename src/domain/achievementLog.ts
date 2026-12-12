/**
 * Achievement log ("Logros" page): category derived from the achievement code,
 * month grouping and Spanish date labels. Pure: the caller passes the time zone.
 */
import { isTogetherAchievementCode } from "./together";

export const ACHIEVEMENT_CATEGORIES = [
  "records",
  "cardio",
  "workouts",
  "consistency",
  "missions",
  "levels",
  "together",
  "other",
] as const;
export type AchievementCategory = (typeof ACHIEVEMENT_CATEGORIES)[number];

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory, string> = {
  records: "Récords",
  cardio: "Cardio",
  workouts: "Entrenamientos",
  consistency: "Constancia",
  missions: "Misiones",
  levels: "Niveles",
  together: "Juntos",
  other: "Otros",
};

/**
 * Category from the code prefix (see domain/achievements, streak, missions and together).
 * The train-together mission belongs to "together", not "missions".
 */
export function achievementCategory(code: string): AchievementCategory {
  if (isTogetherAchievementCode(code)) return "together";
  if (code.startsWith("pr_cardio")) return "cardio";
  if (code.startsWith("pr_")) return "records";
  if (code.startsWith("workouts:")) return "workouts";
  if (code.startsWith("streak:") || code.startsWith("week_")) return "consistency";
  if (code.startsWith("mission:")) return "missions";
  if (code.startsWith("skill_level:")) return "levels";
  return "other";
}

export function isAchievementCategory(value: unknown): value is AchievementCategory {
  return typeof value === "string" && (ACHIEVEMENT_CATEGORIES as readonly string[]).includes(value);
}

const MONTHS = [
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
];
const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Calendar parts of an instant in `timeZone` (server local time when undefined). */
function calendarParts(date: Date, timeZone?: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** "12 dic 2026". */
export function formatAchievementDate(date: Date, timeZone?: string): string {
  const { year, month, day } = calendarParts(date, timeZone);
  return `${day} ${MONTHS_SHORT[month - 1]} ${year}`;
}

/** "Diciembre 2026". */
function monthLabel(year: number, month: number): string {
  const name = MONTHS[month - 1]!;
  return `${name[0]!.toUpperCase()}${name.slice(1)} ${year}`;
}

export interface LoggedAchievement {
  id: string;
  code: string;
  title: string;
  description: string;
  xp: number;
  unlockedAt: Date;
  /** Unlocked by a workout imported from the watch (Google Health). */
  fromWatch: boolean;
}

export interface AchievementLogItem extends LoggedAchievement {
  category: AchievementCategory;
  dateLabel: string;
}

export interface AchievementMonth {
  /** `YYYY-MM`. */
  key: string;
  label: string;
  items: AchievementLogItem[];
}

export interface AchievementLog {
  /** All of the athlete's achievements (ignores the filter). */
  total: number;
  totalXp: number;
  /** Categories present, in fixed order, with their counts. */
  categories: { id: AchievementCategory; label: string; count: number }[];
  category: AchievementCategory | null;
  /** Achievements matching the filter. */
  matching: number;
  months: AchievementMonth[];
  hasMore: boolean;
}

export const ACHIEVEMENT_PAGE_SIZE = 100;

/**
 * Builds the log: newest first, optionally filtered by category and capped to
 * `limit` items, grouped by calendar month in `timeZone`.
 */
export function buildAchievementLog(
  achievements: LoggedAchievement[],
  options: {
    category?: AchievementCategory | null;
    limit?: number;
    timeZone?: string;
  } = {},
): AchievementLog {
  const { category = null, limit = ACHIEVEMENT_PAGE_SIZE, timeZone } = options;
  const sorted = [...achievements].sort(
    (a, b) => b.unlockedAt.getTime() - a.unlockedAt.getTime() || (a.code < b.code ? 1 : a.code > b.code ? -1 : 0),
  );
  const withCategory = sorted.map((a) => ({
    ...a,
    category: achievementCategory(a.code),
  }));

  const counts = new Map<AchievementCategory, number>();
  for (const a of withCategory) counts.set(a.category, (counts.get(a.category) ?? 0) + 1);

  const matchingItems = category ? withCategory.filter((a) => a.category === category) : withCategory;
  const shown = matchingItems.slice(0, Math.max(0, limit));

  const months: AchievementMonth[] = [];
  for (const a of shown) {
    const { year, month } = calendarParts(a.unlockedAt, timeZone);
    const key = `${year}-${String(month).padStart(2, "0")}`;
    let group = months.at(-1);
    if (group?.key !== key) {
      group = { key, label: monthLabel(year, month), items: [] };
      months.push(group);
    }
    group.items.push({
      ...a,
      dateLabel: formatAchievementDate(a.unlockedAt, timeZone),
    });
  }

  return {
    total: achievements.length,
    totalXp: achievements.reduce((sum, a) => sum + a.xp, 0),
    categories: ACHIEVEMENT_CATEGORIES.filter((c) => counts.has(c)).map((c) => ({
      id: c,
      label: ACHIEVEMENT_CATEGORY_LABELS[c],
      count: counts.get(c)!,
    })),
    category,
    matching: matchingItems.length,
    months,
    hasMore: matchingItems.length > shown.length,
  };
}
