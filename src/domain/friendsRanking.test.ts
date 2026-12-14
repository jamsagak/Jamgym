import { describe, expect, it } from "vitest";
import {
  barHeightPercent,
  earnsWeeklyWin,
  lastFinishedWeek,
  MIN_BAR_PERCENT,
  parseRankingPeriod,
  rankFriends,
  rankingCountLabel,
  rankingPeriodRange,
  rankingScore,
  RANKING_WIN_XP,
  splitPodium,
  weekNumber,
  weeklyWinAchievement,
} from "./friendsRanking";

const visits = (key: string, visitDays: number, trainedDays = 0) => ({ key, visitDays, trainedDays });
const workouts = (key: string, trainedDays: number) => ({ key, visitDays: null, trainedDays });
const ranks = (entries: { key: string; rank: number }[]) => entries.map((e) => [e.key, e.rank]);

describe("parseRankingPeriod", () => {
  it("reads the month only for ?ranking=mes; anything else is the week", () => {
    expect(parseRankingPeriod("mes")).toBe("mes");
    expect(parseRankingPeriod(["mes", "semana"])).toBe("mes");
    expect(parseRankingPeriod("semana")).toBe("semana");
    expect(parseRankingPeriod(undefined)).toBe("semana");
    expect(parseRankingPeriod("")).toBe("semana");
    expect(parseRankingPeriod("MES")).toBe("semana");
    expect(parseRankingPeriod([])).toBe("semana");
  });
});

describe("rankingPeriodRange", () => {
  it("the week is the ISO week (Monday to Sunday) containing today", () => {
    // Sunday 2026-12-13 still belongs to the week that started on Monday 2026-12-07.
    expect(rankingPeriodRange("semana", "2026-12-13")).toEqual({ start: "2026-12-07", end: "2026-12-13", key: "2026-W50" });
    expect(rankingPeriodRange("semana", "2026-12-14")).toEqual({ start: "2026-12-14", end: "2026-12-20", key: "2026-W51" });
  });

  it("ISO week 53 spans the new year and keeps its ISO year", () => {
    // 2026 starts on a Thursday, so it has 53 ISO weeks; the last runs Dec 28 → Jan 3.
    expect(rankingPeriodRange("semana", "2027-01-01")).toEqual({ start: "2026-12-28", end: "2027-01-03", key: "2026-W53" });
    expect(rankingPeriodRange("semana", "2027-01-04").key).toBe("2027-W01");
  });

  it("the month is the calendar month containing today", () => {
    expect(rankingPeriodRange("mes", "2026-12-13")).toEqual({ start: "2026-12-01", end: "2026-12-31", key: "2026-12" });
    expect(rankingPeriodRange("mes", "2027-02-01")).toEqual({ start: "2027-02-01", end: "2027-02-28", key: "2027-02" });
    expect(rankingPeriodRange("mes", "2028-02-29")).toEqual({ start: "2028-02-01", end: "2028-02-29", key: "2028-02" });
    expect(rankingPeriodRange("mes", "2026-04-30")).toEqual({ start: "2026-04-01", end: "2026-04-30", key: "2026-04" });
    expect(rankingPeriodRange("mes", "2027-01-31")).toEqual({ start: "2027-01-01", end: "2027-01-31", key: "2027-01" });
  });
});

describe("lastFinishedWeek", () => {
  it("is the ISO week before the current one, from any day of it", () => {
    const expected = { start: "2026-11-30", end: "2026-12-06", key: "2026-W49" };
    expect(lastFinishedWeek("2026-12-07")).toEqual(expected);
    expect(lastFinishedWeek("2026-12-13")).toEqual(expected);
  });

  it("week 53 is the finished week on the first Monday of the next ISO year", () => {
    expect(lastFinishedWeek("2027-01-04")).toEqual({ start: "2026-12-28", end: "2027-01-03", key: "2026-W53" });
    expect(lastFinishedWeek("2027-01-11").key).toBe("2027-W01");
  });
});

describe("rankingScore", () => {
  it("scores visit days with a visits source, trained days without one", () => {
    expect(rankingScore({ visitDays: 3, trainedDays: 5 })).toEqual({ metric: "visits", score: 3 });
    expect(rankingScore({ visitDays: 0, trainedDays: 5 })).toEqual({ metric: "visits", score: 0 });
    expect(rankingScore({ visitDays: null, trainedDays: 5 })).toEqual({ metric: "workouts", score: 5 });
  });
});

describe("rankFriends", () => {
  it("orders by score with standard competition ranks (1, 2, 2, 4)", () => {
    const ranked = rankFriends([visits("d", 1), visits("b", 3), visits("c", 3), visits("a", 5)]);
    expect(ranks(ranked)).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 2],
      ["d", 4],
    ]);
  });

  it("the Samsung example: 1, 2, 3, 4, 4", () => {
    const ranked = rankFriends([visits("e", 1), visits("d", 1), visits("c", 2), visits("b", 4), visits("a", 6)]);
    expect(ranked.map((e) => e.rank)).toEqual([1, 2, 3, 4, 4]);
  });

  it("breaks score ties by trained days; equal on both → same rank", () => {
    const ranked = rankFriends([visits("a", 3, 2), visits("b", 3, 4), visits("c", 3, 2), visits("d", 2, 9)]);
    expect(ranks(ranked)).toEqual([
      ["b", 1],
      ["a", 2],
      ["c", 2],
      ["d", 4],
    ]);
  });

  it("people without visits are scored by trained days, against others' visits", () => {
    const ranked = rankFriends([visits("visitor", 2, 0), workouts("lifter", 3), workouts("rookie", 0), visits("lazy", 0, 0)]);
    expect(ranked.map((e) => [e.key, e.metric, e.score, e.rank])).toEqual([
      ["lifter", "workouts", 3, 1],
      ["visitor", "visits", 2, 2],
      ["lazy", "visits", 0, 3],
      ["rookie", "workouts", 0, 3],
    ]);
  });

  it("a workouts score ties a visits score only when trained days tie too", () => {
    // Both score 2; the lifter trained 2 days, the visitor logged 1.
    const ranked = rankFriends([visits("visitor", 2, 1), workouts("lifter", 2)]);
    expect(ranks(ranked)).toEqual([
      ["lifter", 1],
      ["visitor", 2],
    ]);
    expect(ranked.map((e) => e.rank)).toEqual([1, 2]);
    expect(rankFriends([visits("visitor", 2, 2), workouts("lifter", 2)]).map((e) => e.rank)).toEqual([1, 1]);
  });

  it("everyone at zero shares rank 1; inside a tie rows follow the key", () => {
    expect(ranks(rankFriends([visits("z", 0), workouts("m", 0), visits("a", 0)]))).toEqual([
      ["a", 1],
      ["m", 1],
      ["z", 1],
    ]);
  });

  it("keeps nobody out and keeps extra fields", () => {
    const ranked = rankFriends([{ ...workouts("x", 0), name: "Ana", self: true }]);
    expect(ranked).toEqual([{ key: "x", visitDays: null, trainedDays: 0, name: "Ana", self: true, metric: "workouts", score: 0, rank: 1 }]);
    expect(rankFriends([])).toEqual([]);
  });

  it("does not mutate its input", () => {
    const input = [visits("b", 1), visits("a", 2)];
    rankFriends(input);
    expect(input.map((e) => e.key)).toEqual(["b", "a"]);
  });
});

describe("earnsWeeklyWin", () => {
  const entry = (rank: number, score: number, self = false) => ({ rank, score, self });

  it("rank 1 with at least two people and a score of at least 1", () => {
    expect(earnsWeeklyWin([entry(1, 3, true), entry(2, 1)])).toBe(true);
    expect(earnsWeeklyWin([entry(1, 1, true), entry(2, 0)])).toBe(true);
  });

  it("ties at the top all win", () => {
    expect(earnsWeeklyWin([entry(1, 2), entry(1, 2, true), entry(3, 0)])).toBe(true);
  });

  it("no win below rank 1, alone, at zero, or without the viewer", () => {
    expect(earnsWeeklyWin([entry(1, 3), entry(2, 2, true)])).toBe(false);
    expect(earnsWeeklyWin([entry(1, 3, true)])).toBe(false);
    expect(earnsWeeklyWin([entry(1, 0, true), entry(1, 0)])).toBe(false);
    expect(earnsWeeklyWin([entry(1, 3), entry(2, 2)])).toBe(false);
    expect(earnsWeeklyWin([])).toBe(false);
  });
});

describe("weeklyWinAchievement", () => {
  it("one idempotent code per ISO week, with modest XP and the week number in the title", () => {
    expect(weeklyWinAchievement("2026-W50")).toEqual({
      code: "ranking_week_1:2026-W50",
      title: "Puesto 1 · semana 50",
      description: "Quedaste en el puesto 1 de la tabla con tus amigos.",
      xp: RANKING_WIN_XP,
      exerciseId: null,
    });
    expect(weeklyWinAchievement("2026-W53").title).toBe("Puesto 1 · semana 53");
    expect(weeklyWinAchievement("2027-W01").title).toBe("Puesto 1 · semana 1");
    expect(RANKING_WIN_XP).toBe(50);
  });

  it("weekNumber reads the ISO week key", () => {
    expect(weekNumber("2026-W09")).toBe(9);
    expect(weekNumber("2026-W53")).toBe(53);
  });
});

describe("splitPodium", () => {
  const people = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

  it("up to five people all stand on the podium", () => {
    expect(splitPodium(people(2))).toEqual({ podium: [1, 2], rest: [] });
    expect(splitPodium(people(5))).toEqual({ podium: [1, 2, 3, 4, 5], rest: [] });
  });

  it("with more, the top three go on the podium and the rest to the list", () => {
    expect(splitPodium(people(6))).toEqual({ podium: [1, 2, 3], rest: [4, 5, 6] });
  });
});

describe("barHeightPercent", () => {
  it("is proportional to the best score", () => {
    expect(barHeightPercent(4, 4)).toBe(100);
    expect(barHeightPercent(2, 4)).toBe(50);
    expect(barHeightPercent(1, 3)).toBe(33);
  });

  it("never drops below the minimum, so zero is visible", () => {
    expect(barHeightPercent(0, 5)).toBe(MIN_BAR_PERCENT);
    expect(barHeightPercent(1, 20)).toBe(MIN_BAR_PERCENT);
    expect(barHeightPercent(0, 0)).toBe(MIN_BAR_PERCENT);
  });
});

describe("rankingCountLabel", () => {
  it("says visitas or entrenamientos, singular for one", () => {
    expect(rankingCountLabel(1, "visits")).toBe("1 visita");
    expect(rankingCountLabel(0, "visits")).toBe("0 visitas");
    expect(rankingCountLabel(4, "visits")).toBe("4 visitas");
    expect(rankingCountLabel(1, "workouts")).toBe("1 entrenamiento");
    expect(rankingCountLabel(3, "workouts")).toBe("3 entrenamientos");
  });
});
