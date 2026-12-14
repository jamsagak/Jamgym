import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENT_CATEGORY_RULES,
  achievementCategory,
  assembleAchievementLog,
  buildAchievementLog,
  formatAchievementDate,
  isAchievementCategory,
  type LoggedAchievement,
} from "./achievementLog";
import { isTogetherAchievementCode } from "./together";

const item = (code: string, unlockedAt: string, xp = 10): LoggedAchievement => ({
  id: code,
  code,
  title: code,
  description: "",
  xp,
  unlockedAt: new Date(unlockedAt),
  fromWatch: false,
});

describe("achievementCategory", () => {
  it.each([
    ["pr_weight:ex:40", "records"],
    ["pr_e1rm:ex:50", "records"],
    ["pr_cardio_duration:ex:30", "cardio"],
    ["pr_cardio_speed:ex:10", "cardio"],
    ["workouts:10", "workouts"],
    ["streak:7", "consistency"],
    ["week_3:2026-W50", "consistency"],
    ["visits:10", "attendance"],
    ["attendance_streak:4", "attendance"],
    ["mission:2026-W50:steps", "missions"],
    ["skill_level:chest:3", "levels"],
    ["duo:2026-12-09", "together"],
    ["duos:5", "together"],
    ["challenge:0b5c1f8e-0000-4000-8000-000000000000", "together"],
    ["mission:2026-W50:train_together", "together"],
    ["ranking_week_1:2026-W50", "together"],
    ["ranking_month_friends_1:2026-11", "together"],
    ["ranking_month_branch_1:2026-11", "together"],
    ["ranking_month_global_1:2026-12", "together"],
    ["mission:2026-W50:train_days", "missions"],
    ["something_new", "other"],
  ])("%s → %s", (code, category) => {
    expect(achievementCategory(code)).toBe(category);
  });

  it("the together rules match isTogetherAchievementCode (the SQL mirror uses the rules)", () => {
    const codes = ["duo:2026-12-09", "duos:5", "ranking_week_1:2026-W53", "ranking_month_friends_1:2026-11", "ranking_month_global_1:2027-01", "challenge:x", "mission:2026-W50:train_together", "mission:2026-W50:train_days", "streak:3", "pr_weight:x:1"];
    const together = ACHIEVEMENT_CATEGORY_RULES.filter((r) => r.category === "together");
    for (const code of codes) {
      const byRules = together.some((r) => code.startsWith(r.prefix) && (!r.suffix || code.endsWith(r.suffix)));
      expect(byRules, code).toBe(isTogetherAchievementCode(code));
    }
  });

  it("validates category ids", () => {
    expect(isAchievementCategory("records")).toBe(true);
    expect(isAchievementCategory("together")).toBe(true);
    expect(isAchievementCategory("nope")).toBe(false);
    expect(isAchievementCategory(undefined)).toBe(false);
  });
});

describe("formatAchievementDate", () => {
  it("formats day, short Spanish month and year in the given time zone", () => {
    expect(formatAchievementDate(new Date("2026-12-12T10:00:00Z"), "UTC")).toBe("12 dic 2026");
    expect(formatAchievementDate(new Date("2026-09-01T10:00:00Z"), "UTC")).toBe("1 sep 2026");
    // 23:30 UTC on Nov 30 is already Dec 1 in Madrid.
    expect(formatAchievementDate(new Date("2026-11-30T23:30:00Z"), "Europe/Madrid")).toBe("1 dic 2026");
  });
});

describe("buildAchievementLog", () => {
  const all = [
    item("workouts:1", "2026-11-03T10:00:00Z", 25),
    item("pr_weight:ex:40", "2026-12-10T10:00:00Z", 20),
    item("streak:3", "2026-12-12T10:00:00Z", 30),
    item("pr_cardio_speed:ex:9", "2026-11-20T10:00:00Z", 15),
  ];

  it("groups newest first by month with totals and present categories", () => {
    const log = buildAchievementLog(all, { timeZone: "UTC" });
    expect(log.total).toBe(4);
    expect(log.totalXp).toBe(90);
    expect(log.matching).toBe(4);
    expect(log.hasMore).toBe(false);
    expect(log.months.map((m) => m.label)).toEqual(["Diciembre 2026", "Noviembre 2026"]);
    expect(log.months[0]!.items.map((i) => i.code)).toEqual(["streak:3", "pr_weight:ex:40"]);
    expect(log.months[0]!.items[0]!.dateLabel).toBe("12 dic 2026");
    expect(log.categories).toEqual([
      { id: "records", label: "Récords", count: 1 },
      { id: "cardio", label: "Cardio", count: 1 },
      { id: "workouts", label: "Entrenamientos", count: 1 },
      { id: "consistency", label: "Constancia", count: 1 },
    ]);
  });

  it("filters by category but keeps overall totals", () => {
    const log = buildAchievementLog(all, {
      category: "records",
      timeZone: "UTC",
    });
    expect(log.total).toBe(4);
    expect(log.matching).toBe(1);
    expect(log.months.flatMap((m) => m.items.map((i) => i.code))).toEqual(["pr_weight:ex:40"]);
  });

  it("lists the together category after levels and before other, labelled Juntos", () => {
    const log = buildAchievementLog(
      [item("something_new", "2026-12-01T10:00:00Z"), item("duo:2026-12-09", "2026-12-09T10:00:00Z"), item("skill_level:chest:2", "2026-12-02T10:00:00Z")],
      { timeZone: "UTC" },
    );
    expect(log.categories.map((c) => [c.id, c.label])).toEqual([
      ["levels", "Niveles"],
      ["together", "Juntos"],
      ["other", "Otros"],
    ]);
    const together = buildAchievementLog([item("duo:2026-12-09", "2026-12-09T10:00:00Z"), item("streak:3", "2026-12-08T10:00:00Z")], {
      category: "together",
      timeZone: "UTC",
    });
    expect(together.months.flatMap((m) => m.items.map((i) => i.code))).toEqual(["duo:2026-12-09"]);
  });

  it("caps the list and reports there is more", () => {
    const log = buildAchievementLog(all, { limit: 2, timeZone: "UTC" });
    expect(log.months.flatMap((m) => m.items).length).toBe(2);
    expect(log.hasMore).toBe(true);
  });

  it("is empty for an athlete without achievements", () => {
    const log = buildAchievementLog([], { timeZone: "UTC" });
    expect(log).toMatchObject({
      total: 0,
      totalXp: 0,
      matching: 0,
      months: [],
      categories: [],
      hasMore: false,
    });
  });
});

describe("assembleAchievementLog", () => {
  const totals = [
    { category: "records" as const, count: 40, xp: 800 },
    { category: "consistency" as const, count: 2, xp: 60 },
    { category: "together" as const, count: 0, xp: 0 },
  ];

  it("takes totals and counts from the aggregates, the items from the page", () => {
    const page = [item("pr_weight:ex:40", "2026-12-10T10:00:00Z", 20), item("pr_weight:ex:35", "2026-11-28T10:00:00Z", 20)];
    const log = assembleAchievementLog(totals, page, { category: "records", limit: 2, timeZone: "UTC" });
    expect(log).toMatchObject({ total: 42, totalXp: 860, matching: 40, hasMore: true, category: "records" });
    expect(log.categories).toEqual([
      { id: "records", label: "Récords", count: 40 },
      { id: "consistency", label: "Constancia", count: 2 },
    ]);
    expect(log.months.map((m) => [m.label, m.items.map((i) => [i.code, i.category])])).toEqual([
      ["Diciembre 2026", [["pr_weight:ex:40", "records"]]],
      ["Noviembre 2026", [["pr_weight:ex:35", "records"]]],
    ]);
  });

  it("has no more when the page holds every matching achievement", () => {
    const log = assembleAchievementLog(totals, [item("streak:3", "2026-12-12T10:00:00Z", 30), item("streak:7", "2026-12-01T10:00:00Z", 30)], {
      category: "consistency",
      timeZone: "UTC",
    });
    expect(log.matching).toBe(2);
    expect(log.hasMore).toBe(false);
  });

  it("matches the in-memory build", () => {
    const all = [
      item("workouts:1", "2026-11-03T10:00:00Z", 25),
      item("pr_weight:ex:40", "2026-12-10T10:00:00Z", 20),
      item("streak:3", "2026-12-12T10:00:00Z", 30),
      item("duo:2026-12-09", "2026-12-09T10:00:00Z", 30),
    ];
    const sorted = [...all].sort((a, b) => b.unlockedAt.getTime() - a.unlockedAt.getTime());
    const counts = new Map<string, { count: number; xp: number }>();
    for (const a of all) {
      const c = achievementCategory(a.code);
      const t = counts.get(c) ?? { count: 0, xp: 0 };
      counts.set(c, { count: t.count + 1, xp: t.xp + a.xp });
    }
    const aggregated = [...counts].map(([category, t]) => ({ category: category as ReturnType<typeof achievementCategory>, ...t }));
    expect(assembleAchievementLog(aggregated, sorted.slice(0, 3), { limit: 3, timeZone: "UTC" })).toEqual(
      buildAchievementLog(all, { limit: 3, timeZone: "UTC" }),
    );
  });
});
