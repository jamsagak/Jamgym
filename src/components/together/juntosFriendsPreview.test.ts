import { describe, expect, it } from "vitest";
import { friendsPreview, seeAllLabel } from "./juntosFriendsPreview";

const p = (username: string) => ({ username });
const names = (list: { username: string }[]) => list.map((x) => x.username);

describe("friendsPreview", () => {
  it("puts friends with something today first, then fills alphabetically without repeats", () => {
    const today = [p("zoe"), p("bruno")];
    const alpha = [p("ana"), p("bruno"), p("carla"), p("dani")];
    expect(names(friendsPreview(today, alpha, 4))).toEqual(["zoe", "bruno", "ana", "carla"]);
  });

  it("never shows more than the limit", () => {
    const today = Array.from({ length: 12 }, (_, i) => p(`t${String(i).padStart(2, "0")}`));
    const alpha = Array.from({ length: 20 }, (_, i) => p(`a${String(i).padStart(2, "0")}`));
    const shown = friendsPreview(today, alpha, 10);
    expect(shown).toHaveLength(10);
    expect(names(shown)).toEqual(names(today.slice(0, 10)));
  });

  it("2 × limit alphabetical rows always fill the preview, even when they repeat everyone of today", () => {
    const alpha = Array.from({ length: 20 }, (_, i) => p(`f${String(i).padStart(2, "0")}`));
    const today = alpha.slice(0, 3);
    expect(names(friendsPreview(today, alpha, 10))).toEqual(names(alpha.slice(0, 10)));
    const lateToday = alpha.slice(15, 18);
    expect(names(friendsPreview(lateToday, alpha, 10))).toEqual([...names(lateToday), ...names(alpha.slice(0, 7))]);
  });

  it("handles no friends and no activity", () => {
    expect(friendsPreview([], [], 10)).toEqual([]);
    expect(names(friendsPreview([], [p("ana")], 10))).toEqual(["ana"]);
  });
});

describe("seeAllLabel", () => {
  it("adds the total only when the preview hides someone", () => {
    expect(seeAllLabel("Ver todos", 150, 10)).toBe("Ver todos (150)");
    expect(seeAllLabel("Ver todas", 3, 3)).toBe("Ver todas");
    expect(seeAllLabel("Ver todas", 2, 2)).toBe("Ver todas");
  });
});
