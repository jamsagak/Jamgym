/**
 * Achievement log ("Logros" page): category derived from the achievement code,
 * month grouping and Spanish date labels. Pure: the caller passes the time zone.
 */
export const ACHIEVEMENT_CATEGORIES = [
  "records",
  "cardio",
  "workouts",
  "consistency",
  "attendance",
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
  attendance: "Asistencia",
  missions: "Misiones",
  levels: "Niveles",
  together: "Juntos",
  other: "Otros",
};

/**
 * Category rules in order, first match wins: a code starting with `prefix` (and ending with
 * `suffix`, when given). The server mirrors them in SQL to count and filter in the database.
 * The train-together mission belongs to "together", not "missions" (see isTogetherAchievementCode).
 */
export const ACHIEVEMENT_CATEGORY_RULES: readonly { category: AchievementCategory; prefix: string; suffix?: string }[] = [
  { category: "together", prefix: "duo:" },
  { category: "together", prefix: "duos:" },
  { category: "together", prefix: "challenge:" },
  { category: "together", prefix: "ranking_week_1:" },
  { category: "together", prefix: "ranking_month_" },
  { category: "together", prefix: "mission:", suffix: ":train_together" },
  { category: "cardio", prefix: "pr_cardio" },
  { category: "records", prefix: "pr_" },
  { category: "workouts", prefix: "workouts:" },
  { category: "consistency", prefix: "streak:" },
  { category: "consistency", prefix: "week_" },
  { category: "attendance", prefix: "visits:" },
  { category: "attendance", prefix: "attendance_streak:" },
  { category: "missions", prefix: "mission:" },
  { category: "levels", prefix: "skill_level:" },
];

/** Category from the code prefix (see domain/achievements, streak, missions and together). */
export function achievementCategory(code: string): AchievementCategory {
  const rule = ACHIEVEMENT_CATEGORY_RULES.find((r) => code.startsWith(r.prefix) && (!r.suffix || code.endsWith(r.suffix)));
  return rule?.category ?? "other";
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

/** Count and XP of one category (the server aggregates them in SQL). */
export interface AchievementCategoryTotal {
  category: AchievementCategory;
  count: number;
  xp: number;
}

/**
 * Assembles the log from per-category totals and one page of achievements already filtered
 * by `category`, newest first and at most `limit` long (the server queries both in SQL, so
 * a long-term member never loads every row). Groups the page by calendar month in `timeZone`.
 */
export function assembleAchievementLog(
  totals: readonly AchievementCategoryTotal[],
  page: readonly LoggedAchievement[],
  options: {
    category?: AchievementCategory | null;
    limit?: number;
    timeZone?: string;
  } = {},
): AchievementLog {
  const { category = null, limit = ACHIEVEMENT_PAGE_SIZE, timeZone } = options;
  const counts = new Map<AchievementCategory, number>();
  for (const t of totals) if (t.count > 0) counts.set(t.category, (counts.get(t.category) ?? 0) + t.count);
  const total = totals.reduce((sum, t) => sum + t.count, 0);
  const matching = category ? (counts.get(category) ?? 0) : total;
  const shown = page.slice(0, Math.max(0, limit));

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
      category: achievementCategory(a.code),
      dateLabel: formatAchievementDate(a.unlockedAt, timeZone),
    });
  }

  return {
    total,
    totalXp: totals.reduce((sum, t) => sum + t.xp, 0),
    categories: ACHIEVEMENT_CATEGORIES.filter((c) => counts.has(c)).map((c) => ({
      id: c,
      label: ACHIEVEMENT_CATEGORY_LABELS[c],
      count: counts.get(c)!,
    })),
    category,
    matching,
    months,
    hasMore: matching > shown.length,
  };
}

/**
 * Builds the log from every achievement in memory: newest first, optionally filtered by
 * category and capped to `limit` items, grouped by calendar month in `timeZone`.
 */
export function buildAchievementLog(
  achievements: LoggedAchievement[],
  options: {
    category?: AchievementCategory | null;
    limit?: number;
    timeZone?: string;
  } = {},
): AchievementLog {
  const { category = null, limit = ACHIEVEMENT_PAGE_SIZE } = options;
  const sorted = [...achievements].sort(
    (a, b) => b.unlockedAt.getTime() - a.unlockedAt.getTime() || (a.code < b.code ? 1 : a.code > b.code ? -1 : 0),
  );
  const totals = new Map<AchievementCategory, AchievementCategoryTotal>();
  for (const a of sorted) {
    const c = achievementCategory(a.code);
    const t = totals.get(c) ?? { category: c, count: 0, xp: 0 };
    t.count += 1;
    t.xp += a.xp;
    totals.set(c, t);
  }
  const page = (category ? sorted.filter((a) => achievementCategory(a.code) === category) : sorted).slice(0, Math.max(0, limit));
  return assembleAchievementLog([...totals.values()], page, options);
}
