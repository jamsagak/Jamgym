/**
 * Experience points and levels. Each muscle group is a "skill" that levels up.
 */
import { MUSCLE_GROUPS, type MuscleGroup } from "./types";

/** XP for one strength set: max(1, round(weight × reps / 10)); bodyweight sets earn their reps. */
export function strengthSetXp(weightKg: number, reps: number): number {
  if (reps <= 0) return 0;
  if (weightKg <= 0) return reps;
  return Math.max(1, Math.round((weightKg * reps) / 10));
}

/**
 * XP for a cardio session: round(duration × (1 + incline / 10) × speed / 4). Machines logged
 * by time only (bike, elliptical, rower, rope, stairs: speed 0) count as a 4 km/h effort, i.e.
 * 1 XP per minute, instead of earning nothing.
 */
export function cardioXp(durationMin: number, inclinePct: number, speedKmh: number): number {
  if (durationMin <= 0) return 0;
  const pace = speedKmh > 0 ? speedKmh / 4 : 1;
  return Math.round(durationMin * (1 + Math.max(0, inclinePct) / 10) * pace);
}

/** Cumulative XP needed to reach level n: 50 · n². */
export function xpForLevel(level: number): number {
  return 50 * level * level;
}

/** Level reached with the given cumulative XP (level 0 until 50 XP). */
export function levelForXp(xp: number): number {
  if (xp <= 0) return 0;
  let level = Math.floor(Math.sqrt(xp / 50));
  // Guard against floating point error around exact boundaries.
  while (xpForLevel(level + 1) <= xp) level += 1;
  while (level > 0 && xpForLevel(level) > xp) level -= 1;
  return level;
}

export interface LevelProgress {
  xp: number;
  level: number;
  /** XP accumulated inside the current level. */
  current: number;
  /** XP span of the current level. */
  needed: number;
  /** 0..1 progress toward the next level. */
  ratio: number;
}

export function levelProgress(xp: number): LevelProgress {
  const level = levelForXp(xp);
  const floor = xpForLevel(level);
  const needed = xpForLevel(level + 1) - floor;
  const current = xp - floor;
  return { xp, level, current, needed, ratio: needed > 0 ? current / needed : 0 };
}

export type SkillXp = Record<MuscleGroup, number>;

export function emptySkillXp(): SkillXp {
  return Object.fromEntries(MUSCLE_GROUPS.map((m) => [m, 0])) as SkillXp;
}

export interface XpStrengthEntry {
  muscleGroup: MuscleGroup;
  weightKg: number;
  reps: number;
}

export interface XpCardioEntry {
  durationMin: number;
  inclinePct: number;
  speedKmh: number;
}

/** Sums XP per skill. Cardio always accrues to the `cardio` skill. */
export function accumulateSkillXp(
  strength: XpStrengthEntry[],
  cardio: XpCardioEntry[],
  base: SkillXp = emptySkillXp(),
): SkillXp {
  const result = { ...base };
  for (const s of strength) result[s.muscleGroup] += strengthSetXp(s.weightKg, s.reps);
  for (const c of cardio) result.cardio += cardioXp(c.durationMin, c.inclinePct, c.speedKmh);
  return result;
}

export function totalXp(skills: SkillXp): number {
  return Object.values(skills).reduce((a, b) => a + b, 0);
}
