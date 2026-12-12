import { describe, expect, it } from "vitest";
import {
  achievementCategory,
  buildAchievementLog,
  formatAchievementDate,
  isAchievementCategory,
  type LoggedAchievement,
} from "./achievementLog";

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
    ["mission:2026-W50:steps", "missions"],
    ["skill_level:chest:3", "levels"],
    ["duo:2026-12-09", "together"],
    ["duos:5", "together"],
    ["challenge:0b5c1f8e-0000-4000-8000-000000000000", "together"],
    ["mission:2026-W50:train_together", "together"],
    ["mission:2026-W50:train_days", "missions"],
    ["something_new", "other"],
  ])("%s → %s", (code, category) => {
    expect(achievementCategory(code)).toBe(category);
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
