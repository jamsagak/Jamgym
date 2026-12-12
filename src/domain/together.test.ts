import { describe, expect, it } from "vitest";
import {
  challengeAchievement,
  challengeProgress,
  commonTrainingDays,
  duoAchievements,
  inviteState,
  nextMonday,
  planAdherence,
  rankAdherence,
  upcomingDatesForWeekdays,
  validateInviteSchedule,
} from "./together";

// 2026-12-09 is a Wednesday; its ISO week runs Monday 2026-12-07 to Sunday 2026-12-13.
const TODAY = "2026-12-09";

describe("validateInviteSchedule", () => {
  const check = (date: string, time: string, nowTime = "10:00") => validateInviteSchedule({ date, time, today: TODAY, nowTime });

  it("accepts later today", () => {
    expect(check(TODAY, "18:30")).toEqual({ ok: true });
  });
  it("rejects the current minute as past", () => {
    expect(check(TODAY, "10:00")).toEqual({ ok: false, reason: "past" });
    expect(check(TODAY, "09:59")).toEqual({ ok: false, reason: "past" });
  });
  it("rejects yesterday as past", () => {
    expect(check("2026-12-08", "20:00")).toEqual({ ok: false, reason: "past" });
  });
  it("accepts up to 14 days ahead and rejects 15", () => {
    expect(check("2026-12-23", "07:00")).toEqual({ ok: true });
    expect(check("2026-12-24", "07:00")).toEqual({ ok: false, reason: "too_far" });
  });
  it("rejects dates and times that do not exist", () => {
    expect(check("2026-02-30", "10:30")).toEqual({ ok: false, reason: "format" });
    expect(check("2026-12-10", "24:00")).toEqual({ ok: false, reason: "format" });
    expect(check("2026-12-10", "9:00")).toEqual({ ok: false, reason: "format" });
    expect(check("10/12/2026", "09:00")).toEqual({ ok: false, reason: "format" });
    expect(check("2026-12-10", "00:00")).toEqual({ ok: true });
    expect(check("2026-12-10", "23:59")).toEqual({ ok: true });
  });
});

describe("inviteState", () => {
  it("a pending invite whose day went by expired", () => {
    expect(inviteState({ status: "pending", sessionDate: "2026-12-08" }, TODAY)).toBe("expired");
  });
  it("an accepted invite whose day went by is past", () => {
    expect(inviteState({ status: "accepted", sessionDate: "2026-12-08" }, TODAY)).toBe("past");
  });
  it("accepted today stays accepted", () => {
    expect(inviteState({ status: "accepted", sessionDate: TODAY }, TODAY)).toBe("accepted");
  });
  it("pending today or later stays pending", () => {
    expect(inviteState({ status: "pending", sessionDate: TODAY }, TODAY)).toBe("pending");
  });
  it("declined and cancelled keep their status, even in the past", () => {
    expect(inviteState({ status: "declined", sessionDate: "2026-12-01" }, TODAY)).toBe("declined");
    expect(inviteState({ status: "cancelled", sessionDate: "2026-12-01" }, TODAY)).toBe("cancelled");
    expect(inviteState({ status: "cancelled", sessionDate: "2026-12-12" }, TODAY)).toBe("cancelled");
  });
});

describe("commonTrainingDays", () => {
  it("is empty for disjoint plans", () => {
    expect(commonTrainingDays([1, 3, 5], [2, 4])).toEqual([]);
  });
  it("collapses duplicates", () => {
    expect(commonTrainingDays([1, 1, 3], [3, 1, 3])).toEqual([1, 3]);
  });
  it("returns weekdays in ascending order", () => {
    expect(commonTrainingDays([6, 2, 4], [4, 6, 2, 7])).toEqual([2, 4, 6]);
  });
});

describe("upcomingDatesForWeekdays", () => {
  it("includes today when listed", () => {
    expect(upcomingDatesForWeekdays([3], TODAY)).toEqual(["2026-12-09", "2026-12-16", "2026-12-23"]);
  });
  it("wraps from Sunday into the next week", () => {
    // 2026-12-13 is a Sunday.
    expect(upcomingDatesForWeekdays([1, 7], "2026-12-13")).toEqual(["2026-12-13", "2026-12-14", "2026-12-20"]);
  });
  it("is empty without days", () => {
    expect(upcomingDatesForWeekdays([], TODAY)).toEqual([]);
  });
  it("respects count and horizon", () => {
    expect(upcomingDatesForWeekdays([1, 2, 3, 4, 5, 6, 7], TODAY, 14, 2)).toEqual(["2026-12-09", "2026-12-10"]);
    expect(upcomingDatesForWeekdays([1], TODAY, 5)).toEqual(["2026-12-14"]);
    expect(upcomingDatesForWeekdays([3], TODAY, 14, 5)).toEqual(["2026-12-09", "2026-12-16", "2026-12-23"]);
  });
});

describe("duoAchievements", () => {
  const codes = (weekDuoCount: number, lifetimeDuoCount: number) =>
    duoAchievements({ date: TODAY, weekDuoCount, lifetimeDuoCount }).map((a) => a.code);

  it("the first duo gives the day bonus and the first milestone", () => {
    const result = duoAchievements({ date: TODAY, weekDuoCount: 0, lifetimeDuoCount: 0 });
    expect(result.map((a) => a.code)).toEqual(["duo:2026-12-09", "duos:1"]);
    expect(result[0]).toMatchObject({ title: "Entreno en dúo", xp: 30, exerciseId: null });
    expect(result[1]).toMatchObject({ xp: 20, exerciseId: null });
  });
  it("the 4th duo reaches no milestone", () => {
    expect(codes(1, 3)).toEqual(["duo:2026-12-09"]);
  });
  it("the 5th duo unlocks duos:5", () => {
    const result = duoAchievements({ date: TODAY, weekDuoCount: 2, lifetimeDuoCount: 4 });
    expect(result.map((a) => a.code)).toEqual(["duo:2026-12-09", "duos:5"]);
    expect(result[1]).toMatchObject({ title: "Dúo x5", xp: 40 });
  });
  it("milestones 10 and 25 carry their XP", () => {
    expect(duoAchievements({ date: TODAY, weekDuoCount: 0, lifetimeDuoCount: 9 })[1]).toMatchObject({ code: "duos:10", xp: 60 });
    expect(duoAchievements({ date: TODAY, weekDuoCount: 0, lifetimeDuoCount: 24 })[1]).toMatchObject({ code: "duos:25", xp: 100 });
  });
  it("the weekly cap blocks the bonus and the milestone", () => {
    expect(codes(3, 4)).toEqual([]);
  });
});

describe("planAdherence", () => {
  const week = { weekStart: "2026-12-07", weekEnd: "2026-12-13", routineStartedOn: "2026-11-01" };

  it("3-day plan trained twice → 2/3", () => {
    expect(planAdherence({ ...week, scheduledDays: [1, 3, 5], trainedDates: ["2026-12-07", "2026-12-09"] })).toEqual({
      planned: 3,
      done: 2,
      ratio: 2 / 3,
    });
  });
  it("done is capped at planned and not tied to the weekday", () => {
    const trainedDates = ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-12"];
    expect(planAdherence({ ...week, scheduledDays: [1, 3, 5], trainedDates })).toEqual({ planned: 3, done: 3, ratio: 1 });
  });
  it("a routine started on Thursday only plans the rest of the week", () => {
    // Started Thursday 2026-12-10: of Mon/Wed/Fri only Friday is left.
    expect(planAdherence({ ...week, routineStartedOn: "2026-12-10", scheduledDays: [1, 3, 5], trainedDates: [] }).planned).toBe(1);
  });
  it("no scheduled days plans nothing", () => {
    expect(planAdherence({ ...week, scheduledDays: [], trainedDates: ["2026-12-07"] })).toEqual({ planned: 0, done: 0, ratio: 0 });
  });
  it("dates before the routine started or outside the week are not counted", () => {
    const result = planAdherence({
      ...week,
      routineStartedOn: "2026-12-10",
      scheduledDays: [4, 5, 6],
      trainedDates: ["2026-12-07", "2026-12-09", "2026-12-11", "2026-12-14"],
    });
    expect(result).toEqual({ planned: 3, done: 1, ratio: 1 / 3 });
  });
});

describe("rankAdherence", () => {
  it("orders by ratio, then done, then key, with competition ranks", () => {
    const ranked = rankAdherence([
      { key: "c", planned: 3, done: 2 },
      { key: "b", planned: 3, done: 3 },
      { key: "a", planned: 3, done: 3 },
      { key: "d", planned: 4, done: 4 },
      { key: "e", planned: 6, done: 4 },
    ]);
    expect(ranked.map((e) => [e.key, e.rank])).toEqual([
      ["d", 1],
      ["a", 2],
      ["b", 2],
      // Same ratio as c, more sessions done: ranked ahead, not tied.
      ["e", 4],
      ["c", 5],
    ]);
    expect(ranked[0]!.ratio).toBe(1);
  });
  it("ties share a rank and the next rank skips", () => {
    const ranked = rankAdherence([
      { key: "b", planned: 2, done: 1 },
      { key: "a", planned: 4, done: 1 },
      { key: "c", planned: 2, done: 1 },
    ]);
    expect(ranked.map((e) => [e.key, e.rank])).toEqual([
      ["b", 1],
      ["c", 1],
      ["a", 3],
    ]);
  });
  it("removes entries with nothing planned or nothing done", () => {
    const ranked = rankAdherence([
      { key: "zero", planned: 3, done: 0 },
      { key: "noplan", planned: 0, done: 0 },
      { key: "ok", planned: 2, done: 1 },
    ]);
    expect(ranked).toEqual([{ key: "ok", planned: 2, done: 1, ratio: 0.5, rank: 1 }]);
  });
  it("keeps extra fields of the entries", () => {
    expect(rankAdherence([{ key: "x", planned: 1, done: 1, name: "Ana" }])[0]).toMatchObject({ name: "Ana", rank: 1 });
  });
});

describe("challengeProgress", () => {
  const START = "2026-12-07"; // Monday

  it("all weeks hit → completed and finished, even mid last week", () => {
    const progress = challengeProgress({
      startWeek: START,
      weeks: 2,
      target: 2,
      trainedDates: ["2026-12-07", "2026-12-08", "2026-12-14", "2026-12-15"],
      today: "2026-12-16",
    });
    expect(progress.weeks.map((w) => w.state)).toEqual(["hit", "hit"]);
    expect(progress.weeks[0]).toMatchObject({ weekKey: "2026-W50", start: "2026-12-07", end: "2026-12-13", done: 2, target: 2 });
    expect(progress.weeks[1]).toMatchObject({ weekKey: "2026-W51", start: "2026-12-14", end: "2026-12-20" });
    expect(progress).toMatchObject({ completed: true, failed: false, finished: true });
  });
  it("one missed week → failed and finished", () => {
    const progress = challengeProgress({
      startWeek: START,
      weeks: 4,
      target: 3,
      trainedDates: ["2026-12-07", "2026-12-09"],
      today: "2026-12-15",
    });
    expect(progress.weeks.map((w) => w.state)).toEqual(["missed", "current", "upcoming", "upcoming"]);
    expect(progress.weeks[0]!.done).toBe(2);
    expect(progress).toMatchObject({ completed: false, failed: true, finished: true });
  });
  it("not started → every week upcoming", () => {
    const progress = challengeProgress({ startWeek: START, weeks: 2, target: 3, trainedDates: ["2026-12-05"], today: "2026-12-05" });
    expect(progress.weeks.map((w) => w.state)).toEqual(["upcoming", "upcoming"]);
    expect(progress.weeks.map((w) => w.done)).toEqual([0, 0]);
    expect(progress).toMatchObject({ completed: false, failed: false, finished: false });
  });
  it("target 1 is hit with one day and done is capped at the target", () => {
    const progress = challengeProgress({
      startWeek: START,
      weeks: 2,
      target: 1,
      trainedDates: ["2026-12-08", "2026-12-08", "2026-12-09"],
      today: "2026-12-09",
    });
    expect(progress.weeks[0]).toMatchObject({ state: "hit", done: 1 });
    expect(progress.weeks[1]!.state).toBe("upcoming");
    expect(progress).toMatchObject({ completed: false, failed: false, finished: false });
  });
});

describe("challengeAchievement", () => {
  it("gives 10 XP per week and never names anyone", () => {
    expect(challengeAchievement("abc", 4)).toEqual({
      code: "challenge:abc",
      title: "Reto cumplido",
      description: "4 semanas cumpliendo tu plan.",
      xp: 40,
      exerciseId: null,
    });
    expect(challengeAchievement("abc", 2).xp).toBe(20);
  });
});

describe("nextMonday", () => {
  it("is the Monday of the following ISO week", () => {
    expect(nextMonday("2026-12-09")).toBe("2026-12-14");
    expect(nextMonday("2026-12-07")).toBe("2026-12-14");
    expect(nextMonday("2026-12-13")).toBe("2026-12-14");
    expect(nextMonday("2026-12-31")).toBe("2027-01-04");
  });
});
