import { describe, expect, it } from "vitest";
import {
  barHeightPercent,
  friendsBoardRows,
  FRIENDS_RANKING_TOP,
  MIN_BAR_PERCENT,
  rankFriends,
  rankingCountLabel,
  rankingParticipantIds,
  rankingScore,
} from "./friendsRanking";

const visits = (key: string, visitDays: number, trainedDays = 0) => ({ key, visitDays, trainedDays });
const workouts = (key: string, trainedDays: number) => ({ key, visitDays: null, trainedDays });
const ranks = (entries: { key: string; rank: number }[]) => entries.map((e) => [e.key, e.rank]);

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

describe("friendsBoardRows", () => {
  const row = (rank: number, self = false) => ({ rank, self });
  const ranked = (n: number, selfAt: number) => Array.from({ length: n }, (_, i) => row(i + 1, i + 1 === selfAt));
  /** What the server sends: the first FRIENDS_RANKING_TOP rows and the viewer's row. */
  const sent = (n: number, selfAt: number) => {
    const all = ranked(n, selfAt);
    return [all.slice(0, FRIENDS_RANKING_TOP), all[selfAt - 1]!, n] as const;
  };

  it("up to five people all stand on the podium", () => {
    expect(friendsBoardRows(...sent(2, 2))).toEqual({ podium: [row(1), row(2, true)], rest: [], viewerOutside: null });
    expect(friendsBoardRows(...sent(5, 1)).podium.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
  });

  it("with more, the top three go on the podium and the list stops at the tenth", () => {
    const six = friendsBoardRows(...sent(6, 4));
    expect([six.podium.map((r) => r.rank), six.rest.map((r) => r.rank), six.viewerOutside]).toEqual([[1, 2, 3], [4, 5, 6], null]);
    const many = friendsBoardRows(...sent(150, 7));
    expect(many.podium).toHaveLength(3);
    expect(many.rest.map((r) => r.rank)).toEqual([4, 5, 6, 7, 8, 9, 10]);
    expect(many.viewerOutside).toBeNull();
  });

  it("the viewer further down shows apart, after the tenth", () => {
    const { podium, rest, viewerOutside } = friendsBoardRows(...sent(150, 120));
    expect(podium).toHaveLength(3);
    expect(rest).toHaveLength(7);
    expect(viewerOutside).toEqual(row(120, true));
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

describe("rankingParticipantIds", () => {
  const friend = (id: string, sharing = true, trainer = false) => ({ id, sharing, trainer });

  it("the viewer plus the sharing friends; nothing below two people", () => {
    expect(rankingParticipantIds("me", false, [friend("a"), friend("b", false), friend("c")])).toEqual(["me", "a", "c"]);
    expect(rankingParticipantIds("me", false, [friend("a", false)])).toEqual([]);
    expect(rankingParticipantIds("me", false, [])).toEqual([]);
  });

  it("trainer friends never take part, so a friend who is a trainer leaves the viewer alone", () => {
    expect(rankingParticipantIds("me", false, [friend("a", true, true), friend("b")])).toEqual(["me", "b"]);
    expect(rankingParticipantIds("me", false, [friend("a", true, true)])).toEqual([]);
  });

  it("a trainer viewer sees only their friends, and needs two of them", () => {
    expect(rankingParticipantIds("me", true, [friend("a"), friend("b"), friend("c", true, true)])).toEqual(["a", "b"]);
    expect(rankingParticipantIds("me", true, [friend("a"), friend("b", false)])).toEqual([]);
  });
});
