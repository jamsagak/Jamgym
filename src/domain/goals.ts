/**
 * Several training goals at once. The athlete may pick 1–5 goals; one of them is
 * the PRIMARY goal that drives every formula (calories, protein, rest, weight
 * recommendation). The others are secondary emphases applied where they are cheap
 * and sensible (see bodyMetrics.repRanges / cardioGuidance). Pure functions.
 */
import { GOALS, type Goal } from "./types";

/** Canonical order (the onboarding cards' order): normalized lists follow it. */
export const GOAL_ORDER: readonly Goal[] = ["hypertrophy", "strength", "fat_loss", "recomposition", "general"];

const isGoal = (v: unknown): v is Goal => typeof v === "string" && (GOALS as readonly string[]).includes(v);

/** Unique, valid goals in canonical order (unknown values are dropped). */
export function normalizeGoals(goals: readonly unknown[] | null | undefined): Goal[] {
  const set = new Set((goals ?? []).filter(isGoal));
  return GOAL_ORDER.filter((g) => set.has(g));
}

/**
 * The primary goal of a selection. Rules, first match wins:
 * 1. `recomposition` anywhere → recomposition.
 * 2. `fat_loss` + `hypertrophy` → recomposition (lose fat and gain muscle at once).
 * 3. `fat_loss` (alone, or with `strength` / `general`) → fat_loss; strength stays a
 *    secondary emphasis.
 * 4. `hypertrophy` (with or without `strength`) → hypertrophy; strength is secondary.
 * 5. `strength` → strength.
 * 6. Otherwise (only `general`, or nothing) → general. `general` never wins over
 *    another goal: combined with anything, the other goal is the primary one.
 */
export function resolvePrimaryGoal(goals: readonly Goal[] | null | undefined): Goal {
  const set = new Set(goals ?? []);
  if (set.has("recomposition")) return "recomposition";
  if (set.has("fat_loss")) return set.has("hypertrophy") ? "recomposition" : "fat_loss";
  if (set.has("hypertrophy")) return "hypertrophy";
  if (set.has("strength")) return "strength";
  return "general";
}

/**
 * Goals that add a secondary emphasis on top of the primary one. `general` adds
 * nothing (it is the baseline), so it is never secondary.
 */
export function secondaryGoals(goals: readonly Goal[] | null | undefined, primary: Goal = resolvePrimaryGoal(goals ?? [])): Goal[] {
  return normalizeGoals(goals).filter((g) => g !== primary && g !== "general");
}

/** The saved goal list, or the single legacy goal for profiles that predate the list. */
export function goalsOf(profile: { goal: Goal; goals?: readonly string[] | null }): Goal[] {
  const list = normalizeGoals(profile.goals);
  return list.length ? list : [profile.goal];
}

const PRIORITY_TEXT: Record<Goal, string> = {
  hypertrophy: "ganar músculo",
  strength: "ganar fuerza",
  fat_loss: "perder grasa",
  recomposition: "recomposición corporal",
  general: "mantenerte en forma",
};

const ALSO_TEXT: Record<Goal, string> = {
  hypertrophy: "el músculo",
  strength: "la fuerza",
  fat_loss: "la pérdida de grasa",
  recomposition: "la recomposición corporal",
  general: "tu forma física general",
};

const joinEs = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;

/**
 * One line explaining how 2+ goals combine (null for a single goal), e.g.
 * "Prioridad: ganar músculo · también trabajaremos la fuerza".
 */
export function describeGoalCombination(goals: readonly Goal[]): string | null {
  const list = normalizeGoals(goals);
  if (list.length < 2) return null;
  const primary = resolvePrimaryGoal(list);
  if (primary === "recomposition") {
    // Fat loss and muscle gain are what recomposition means: only strength is extra.
    const base = "Tu plan se centrará en recomposición corporal (perder grasa y ganar músculo a la vez)";
    return list.includes("strength") ? `${base} · también trabajaremos la fuerza` : base;
  }
  const others = list.filter((g) => g !== primary);
  return `Prioridad: ${PRIORITY_TEXT[primary]} · también trabajaremos ${joinEs(others.map((g) => ALSO_TEXT[g]))}`;
}
