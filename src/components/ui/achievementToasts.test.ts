import { describe, expect, it } from "vitest";
import { planAchievementToasts } from "./achievementToasts";

const a = (title: string, xp = 10) => ({ title, xp });

describe("achievement toasts (GAM-10)", () => {
  it("one or two achievements show one toast each", () => {
    expect(planAchievementToasts([], [a("Primer entrenamiento", 50)])).toEqual({ kind: "single", items: [a("Primer entrenamiento", 50)] });
    expect(planAchievementToasts([a("X")], [a("Y")])).toEqual({ kind: "single", items: [a("Y")] });
  });

  it("a newcomer's burst becomes one summary with the total XP", () => {
    const burst = [a("Primer entrenamiento", 50), a("Piernas nivel 2", 20), a("Pecho nivel 2", 20), a("Misión cumplida", 40), a("Racha de 3", 30), a("Core nivel 2", 20)];
    expect(planAchievementToasts([], burst)).toEqual({
      kind: "summary",
      title: "Desbloqueaste 6 logros",
      description: "Primer entrenamiento, Piernas nivel 2 y 4 más",
      xp: 180,
      items: burst,
    });
  });

  it("achievements still on screen join the summary instead of stacking", () => {
    const plan = planAchievementToasts([a("A"), a("B")], [a("C")]);
    expect(plan).toMatchObject({ kind: "summary", title: "Desbloqueaste 3 logros", xp: 30 });
    expect(plan.items.map((i) => i.title)).toEqual(["A", "B", "C"]);
  });
});
