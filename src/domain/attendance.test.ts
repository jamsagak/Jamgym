import { describe, expect, it } from "vitest";
import {
  attendanceAchievements,
  clampWeeklyGoal,
  computeAttendance,
  defaultWeeklyGoal,
  EARLIEST_GOAL_WEEK,
  goalForWeek,
  isValidWeeklyGoal,
  visitXp,
  XP_PER_VISIT,
  type AttendanceGoal,
} from "./attendance";
import { addDays, isoDayOfWeek, isoWeekKey } from "./dates";

// 2026-12-14 is a Monday; "today" is Wednesday 2026-12-16 unless a test says otherwise.
const TODAY = "2026-12-16";
const GOAL_3: AttendanceGoal[] = [{ weeklyGoal: 3, effectiveWeek: EARLIEST_GOAL_WEEK }];

/** The first `n` days (Monday on) of the ISO week starting on `monday`. */
const visitsIn = (monday: string, n: number) => Array.from({ length: n }, (_, i) => addDays(monday, i));
/** Several weeks: [monday, visits] pairs. */
const weeks = (...entries: [string, number][]) => entries.flatMap(([monday, n]) => visitsIn(monday, n));

const run = (visits: string[], goals: AttendanceGoal[] = GOAL_3, today = TODAY) => computeAttendance({ visits, goals, today });

describe("computeAttendance: streak", () => {
  it("no visits: nothing counts and the joker is available", () => {
    expect(run([])).toEqual({
      totalVisits: 0,
      visitsThisMonth: 0,
      visitsThisWeek: 0,
      weeklyGoal: 3,
      currentWeekMet: false,
      streakWeeks: 0,
      bestStreakWeeks: 0,
      jokersUsed: 0,
      jokerAvailable: true,
      firstVisit: null,
      lastVisit: null,
    });
  });

  it("counts consecutive met weeks back from last week; the current week is pending until met", () => {
    const history = weeks(["2026-11-23", 3], ["2026-11-30", 4], ["2026-12-07", 3]);
    const pending = run([...history, "2026-12-14"]);
    expect(pending).toMatchObject({ streakWeeks: 3, currentWeekMet: false, visitsThisWeek: 1, weeklyGoal: 3 });
    // Nothing yet this week is still pending, never a break.
    expect(run(history).streakWeeks).toBe(3);
    // Met this week: +1.
    const met = run([...history, ...visitsIn("2026-12-14", 3)]);
    expect(met).toMatchObject({ streakWeeks: 4, currentWeekMet: true, visitsThisWeek: 3 });
  });

  it("distinct dates only: several entries on one day are one visit; future dates are ignored", () => {
    const visits = ["2026-12-07", "2026-12-07", "2026-12-08", "2026-12-08", "2026-12-20"];
    expect(run(visits)).toMatchObject({ totalVisits: 2, streakWeeks: 0, lastVisit: "2026-12-08" });
  });

  it("a missed week without a joker ends the streak", () => {
    // November's joker covers 11-30; 11-23 is a second November miss.
    const visits = weeks(["2026-11-16", 3], ["2026-11-23", 1], ["2026-11-30", 0], ["2026-12-07", 3]);
    expect(run(visits)).toMatchObject({ streakWeeks: 1, jokersUsed: 0, jokerAvailable: true });
  });

  it("the joker protects one missed week per month: it neither breaks nor adds", () => {
    const visits = weeks(["2026-11-09", 3], ["2026-11-16", 3], ["2026-11-23", 3], ["2026-11-30", 1], ["2026-12-07", 3]);
    expect(run(visits)).toMatchObject({ streakWeeks: 4, jokersUsed: 1, jokerAvailable: true });
  });

  it("the month is the month of the week's Monday (11-30 → 12-06 is a November week)", () => {
    // 12-07 (December) and 11-30 (November) both missed: each month's joker covers one.
    const visits = weeks(["2026-11-16", 3], ["2026-11-23", 3], ["2026-11-30", 2], ["2026-12-07", 0]);
    expect(run([...visits, "2026-12-14"])).toMatchObject({ streakWeeks: 2, jokersUsed: 2, jokerAvailable: false });
    // Same misses but 11-23 missed as well: a second November miss ends it.
    const broken = weeks(["2026-11-16", 3], ["2026-11-23", 0], ["2026-11-30", 2], ["2026-12-07", 3]);
    expect(run(broken)).toMatchObject({ streakWeeks: 1, jokersUsed: 0 });
  });

  it("this month's joker is reported as used once the streak spent it", () => {
    // December's week of 12-07 missed, covered by December's joker.
    const visits = weeks(["2026-11-23", 3], ["2026-11-30", 3], ["2026-12-07", 2]);
    expect(run(visits)).toMatchObject({ streakWeeks: 2, jokersUsed: 1, jokerAvailable: false });
    // A miss this week would then end the streak: next week it is 0.
    expect(run([...visits, "2026-12-14"], GOAL_3, "2026-12-23")).toMatchObject({ streakWeeks: 0, jokersUsed: 0 });
  });

  it("a joker only counts when a met week lies beyond it", () => {
    // Met this week, missed last week, nothing before: the joker bridges nothing.
    const visits = [...visitsIn("2026-12-07", 1), ...visitsIn("2026-12-14", 3)];
    expect(run(visits)).toMatchObject({ streakWeeks: 1, jokersUsed: 0, jokerAvailable: true });
  });

  it("stops at the week of the first visit: earlier weeks are never misses", () => {
    // First visit on Wednesday 11-25 (one visit that week, under the goal), then two met weeks.
    const visits = ["2026-11-25", ...weeks(["2026-11-30", 3], ["2026-12-07", 3])];
    expect(run(visits)).toMatchObject({ streakWeeks: 2, jokersUsed: 0, firstVisit: "2026-11-25" });
    // A member whose first week already met the goal.
    expect(run(weeks(["2026-12-07", 3]))).toMatchObject({ streakWeeks: 1 });
    // Visits only this week: pending, no streak, no misses.
    expect(run(["2026-12-14"])).toMatchObject({ streakWeeks: 0, jokersUsed: 0 });
  });

  it("ISO week 53 and the year change: 2026-12-28 → 2027-01-03 is one week of December", () => {
    expect(isoWeekKey("2026-12-28")).toBe("2026-W53");
    expect(isoWeekKey("2027-01-03")).toBe("2026-W53");
    const today = "2027-01-06";
    // Three visits across the new year in the same ISO week: met.
    const visits = [...weeks(["2026-12-14", 3], ["2026-12-21", 3]), "2026-12-28", "2026-12-31", "2027-01-02"];
    expect(run(visits, GOAL_3, today)).toMatchObject({ streakWeeks: 3, visitsThisMonth: 1, visitsThisWeek: 0, jokerAvailable: true });
    // Week 53 missed: December's joker (its Monday is in December). A December miss before it ends the walk.
    const missed = [...weeks(["2026-11-30", 3], ["2026-12-07", 1], ["2026-12-14", 3], ["2026-12-21", 3]), "2026-12-29"];
    expect(run(missed, GOAL_3, today)).toMatchObject({ streakWeeks: 2, jokersUsed: 1, jokerAvailable: true });
    // January's own joker is still there for the current week.
    expect(run(missed, GOAL_3, "2027-01-04").jokerAvailable).toBe(true);
  });

  it("counts long streaks without any cap (more than two years of weeks)", () => {
    const start = "2024-06-03"; // a Monday
    const entries: [string, number][] = [];
    for (let w = start; w < "2026-12-14"; w = addDays(w, 7)) entries.push([w, 3]);
    expect(entries.length).toBeGreaterThan(104);
    expect(isoDayOfWeek(start)).toBe(1);
    const summary = run(weeks(...entries));
    expect(summary.streakWeeks).toBe(entries.length);
    expect(summary.bestStreakWeeks).toBe(entries.length);
    expect(run([...weeks(...entries), ...visitsIn("2026-12-14", 3)]).streakWeeks).toBe(entries.length + 1);
  });

  it("long streaks keep using one joker per month", () => {
    const entries: [string, number][] = [];
    for (let w = "2025-01-06"; w < "2026-12-14"; w = addDays(w, 7)) entries.push([w, 3]);
    // Miss the first week of every month: each one is protected by that month's joker.
    const missed = entries.map(([w, n]): [string, number] => [w, addDays(w, -7).slice(0, 7) !== w.slice(0, 7) ? 0 : n]);
    const misses = missed.filter(([, n]) => n === 0).length;
    const summary = run(weeks(...missed));
    expect(summary.streakWeeks).toBe(entries.length - misses);
    expect(summary.jokersUsed).toBe(misses - (missed[0]![1] === 0 ? 1 : 0));
  });

  it("best streak: the longest run in the history, never below the current one", () => {
    const visits = weeks(
      ["2026-09-07", 3],
      ["2026-09-14", 3],
      ["2026-09-21", 3],
      ["2026-09-28", 3],
      ["2026-10-05", 3],
      // 10-12 and 10-19: two October misses end that run.
      ["2026-10-26", 3],
      ["2026-11-02", 3],
    );
    const summary = run(visits);
    // 11-09 … 12-07 (November twice and December once) are misses: the current streak is 0.
    expect(summary.streakWeeks).toBe(0);
    expect(summary.bestStreakWeeks).toBe(5);
  });
});

describe("computeAttendance: goals and counts", () => {
  it("a goal change applies from its week on; past weeks keep the old goal", () => {
    const goals: AttendanceGoal[] = [
      { weeklyGoal: 3, effectiveWeek: EARLIEST_GOAL_WEEK },
      { weeklyGoal: 2, effectiveWeek: "2026-12-07" },
    ];
    // Two visits a week: only weeks from 12-07 on meet the goal.
    const visits = weeks(["2026-11-23", 2], ["2026-11-30", 2], ["2026-12-07", 2], ["2026-12-14", 2]);
    expect(run(visits, goals)).toMatchObject({ weeklyGoal: 2, currentWeekMet: true, streakWeeks: 2, jokersUsed: 0 });
    // Raising the goal this week: this week needs the new goal, last week kept the old one.
    const raised: AttendanceGoal[] = [...goals, { weeklyGoal: 4, effectiveWeek: "2026-12-14" }];
    expect(run(visits, raised)).toMatchObject({ weeklyGoal: 4, currentWeekMet: false, streakWeeks: 1 });
  });

  it("goalForWeek: latest goal on or before the week; earlier weeks use the earliest goal", () => {
    const goals: AttendanceGoal[] = [
      { weeklyGoal: 5, effectiveWeek: "2026-12-07" },
      { weeklyGoal: 2, effectiveWeek: "2026-11-02" },
    ];
    expect(goalForWeek(goals, "2026-10-26")).toBe(2);
    expect(goalForWeek(goals, "2026-11-30")).toBe(2);
    expect(goalForWeek(goals, "2026-12-07")).toBe(5);
    expect(goalForWeek(goals, "2027-03-01")).toBe(5);
    expect(goalForWeek([], "2026-12-07")).toBe(3);
    expect(goalForWeek([{ weeklyGoal: 12, effectiveWeek: EARLIEST_GOAL_WEEK }], "2026-12-07")).toBe(7);
  });

  it("visits this month, this week and in total", () => {
    const visits = ["2026-11-28", "2026-11-30", "2026-12-01", "2026-12-10", "2026-12-14", "2026-12-16"];
    expect(run(visits)).toMatchObject({ totalVisits: 6, visitsThisMonth: 4, visitsThisWeek: 2, firstVisit: "2026-11-28", lastVisit: "2026-12-16" });
  });

  it("goal helpers", () => {
    expect(EARLIEST_GOAL_WEEK).toBe("1970-01-05");
    expect(isoDayOfWeek(EARLIEST_GOAL_WEEK)).toBe(1);
    expect(defaultWeeklyGoal(null)).toBe(3);
    expect(defaultWeeklyGoal(0)).toBe(3);
    expect(defaultWeeklyGoal(4)).toBe(4);
    expect(defaultWeeklyGoal(7)).toBe(6);
    expect(clampWeeklyGoal(0)).toBe(1);
    expect(clampWeeklyGoal(9)).toBe(7);
    expect(clampWeeklyGoal(Number.NaN)).toBe(3);
    expect([0, 1, 7, 8, 2.5, "3", null].map(isValidWeeklyGoal)).toEqual([false, true, true, false, false, false, false]);
  });
});

describe("visitXp", () => {
  it("10 XP per distinct visit date", () => {
    expect(XP_PER_VISIT).toBe(10);
    expect(visitXp(0)).toBe(0);
    expect(visitXp(142)).toBe(1420);
    expect(visitXp(-3)).toBe(0);
  });
});

describe("attendanceAchievements", () => {
  it("visit milestones and attendance streak milestones (weeks), idempotent by code", () => {
    expect(attendanceAchievements({ totalVisits: 9, bestStreakWeeks: 3, streakWeeks: 3 })).toEqual([]);
    expect(attendanceAchievements({ totalVisits: 10, bestStreakWeeks: 0, streakWeeks: 0 })).toEqual([
      { code: "visits:10", title: "10 visitas", description: "Fuiste 10 veces al gym.", xp: 50, exerciseId: null },
    ]);
    const codes = attendanceAchievements({ totalVisits: 260, bestStreakWeeks: 26, streakWeeks: 4 }).map((a) => a.code);
    expect(codes).toEqual([
      "visits:10",
      "visits:25",
      "visits:50",
      "visits:100",
      "visits:250",
      "attendance_streak:4",
      "attendance_streak:8",
      "attendance_streak:12",
      "attendance_streak:26",
    ]);
    expect(attendanceAchievements({ totalVisits: 0, bestStreakWeeks: 0, streakWeeks: 52 }).at(-1)).toMatchObject({
      code: "attendance_streak:52",
      title: "Asistencia: 52 semanas",
      xp: 520,
    });
  });
});
