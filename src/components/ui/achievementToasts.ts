/**
 * Achievement pop-ups: a few show one by one, a burst becomes one summary (GAM-10). A newcomer's
 * first set can unlock 6-10 achievements at once; stacking a toast for each hides the screen.
 */

export interface AchievementItem {
  title: string;
  xp: number;
}

/** From this many achievements on screen at once, they are shown as one summary toast. */
export const GROUP_FROM = 3;

export type AchievementToastPlan =
  | { kind: "single"; items: AchievementItem[] }
  | { kind: "summary"; title: string; description: string; xp: number; items: AchievementItem[] };

/**
 * How to show `incoming` given the achievements already on screen: one toast each while they are
 * few, otherwise one summary of all of them (it replaces the ones on screen).
 */
export function planAchievementToasts(onScreen: AchievementItem[], incoming: AchievementItem[]): AchievementToastPlan {
  const items = [...onScreen, ...incoming];
  if (items.length < GROUP_FROM) return { kind: "single", items: incoming };
  const named = items.slice(0, 2).map((a) => a.title);
  const rest = items.length - named.length;
  return {
    kind: "summary",
    title: `Desbloqueaste ${items.length} logros`,
    description: `${named.join(", ")} y ${rest} más`,
    xp: items.reduce((sum, a) => sum + a.xp, 0),
    items,
  };
}
