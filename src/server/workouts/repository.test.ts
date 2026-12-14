/**
 * The SQL grouping of getSkillXpTotals and getPreviousBests, simulated in JS, must give exactly
 * what the former one-row-per-set passes gave (accumulateSkillXp and a max over every set).
 */
import { describe, expect, it } from "vitest";
import type { PreviousBests } from "@/domain/achievements";
import { CARDIO_TYPES, type CardioType } from "@/domain/cardio";
import { MAX_CARDIO_XP_MINUTES, MIN_CARDIO_MINUTES } from "@/domain/logRules";
import { epley1RM } from "@/domain/oneRepMax";
import { MUSCLE_GROUPS, type MuscleGroup } from "@/domain/types";
import { accumulateSkillXp, type XpCardioEntry, type XpStrengthEntry } from "@/domain/xp";
import {
  previousBestsFromGroups,
  skillXpFromGroups,
  type CardioBestGroup,
  type CardioXpGroup,
  type StrengthBestGroup,
  type StrengthXpGroup,
} from "./repository";

/** Deterministic PRNG (mulberry32) so a failure is reproducible. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A numeric(p, scale) value as the driver returns it (Number of its decimal text). */
const decimal = (value: number, scale: number) => Number(value.toFixed(scale));

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length)]!;
}

function randomWeight(r: () => number): number {
  const kind = r();
  if (kind < 0.1) return 0;
  if (kind < 0.5) return decimal(Math.floor(r() * 120) * 2.5, 2);
  return decimal(r() * 250, 2); // any 0.01 step, e.g. 12.10 (not exact in binary)
}

interface SetRow extends XpStrengthEntry {
  exerciseId: string;
}

interface LogRow extends XpCardioEntry {
  exerciseId: string;
  cardioType: CardioType;
}

function randomSets(r: () => number, n: number): SetRow[] {
  return Array.from({ length: n }, () => ({
    exerciseId: `e${Math.floor(r() * 6)}`,
    muscleGroup: pick(r, MUSCLE_GROUPS) as MuscleGroup,
    weightKg: randomWeight(r),
    reps: Math.floor(r() * 31),
  }));
}

function randomLogs(r: () => number, n: number): LogRow[] {
  return Array.from({ length: n }, () => ({
    exerciseId: `c${Math.floor(r() * 4)}`,
    durationMin: r() < 0.15 ? pick(r, [0, 2.99, 3, 180, 180.01, 400]) : decimal(r() * 300, 2),
    inclinePct: r() < 0.5 ? 0 : decimal(r() * 15, 1),
    speedKmh: r() < 0.4 ? 0 : decimal(r() * 20, 2),
    rpe: r() < 0.3 ? null : decimal(1 + Math.floor(r() * 19) / 2, 1),
    cardioType: pick(r, CARDIO_TYPES),
  }));
}

/** What the strength and cardio GROUP BY queries of getSkillXpTotals return. */
function groupForXp(sets: SetRow[], logs: LogRow[]): { strength: StrengthXpGroup[]; cardio: CardioXpGroup[] } {
  const strength = new Map<string, StrengthXpGroup>();
  for (const s of sets) {
    const key = `${s.muscleGroup}|${s.weightKg}|${s.reps}`;
    const g = strength.get(key);
    if (g) g.sets += 1;
    else strength.set(key, { muscleGroup: s.muscleGroup, weightKg: s.weightKg, reps: s.reps, sets: 1 });
  }
  const cardio = new Map<string, CardioXpGroup>();
  for (const l of logs) {
    if (!(l.durationMin >= MIN_CARDIO_MINUTES)) continue;
    const durationMin = Math.min(l.durationMin, MAX_CARDIO_XP_MINUTES);
    const key = `${durationMin}|${l.inclinePct}|${l.speedKmh}|${l.rpe}|${l.cardioType}`;
    const g = cardio.get(key);
    if (g) g.logs += 1;
    else cardio.set(key, { durationMin, inclinePct: l.inclinePct, speedKmh: l.speedKmh, rpe: l.rpe, cardioType: l.cardioType, logs: 1 });
  }
  return { strength: [...strength.values()], cardio: [...cardio.values()] };
}

/** What the GROUP BY queries of getPreviousBests return. */
function groupForBests(sets: SetRow[], logs: LogRow[]): { strength: StrengthBestGroup[]; cardio: CardioBestGroup[] } {
  const strength = new Map<string, StrengthBestGroup>();
  for (const s of sets) {
    const key = `${s.exerciseId}|${s.reps}`;
    const g = strength.get(key) ?? { exerciseId: s.exerciseId, reps: s.reps, maxWeightKg: null };
    if (s.weightKg > 0) g.maxWeightKg = Math.max(g.maxWeightKg ?? -Infinity, s.weightKg);
    strength.set(key, g);
  }
  const cardio = new Map<string, CardioBestGroup>();
  for (const l of logs) {
    const g = cardio.get(l.exerciseId) ?? { exerciseId: l.exerciseId, maxDurationMin: null, maxSpeedKmh: null };
    g.maxDurationMin = Math.max(g.maxDurationMin ?? -Infinity, l.durationMin);
    g.maxSpeedKmh = Math.max(g.maxSpeedKmh ?? -Infinity, l.speedKmh);
    cardio.set(l.exerciseId, g);
  }
  return { strength: [...strength.values()], cardio: [...cardio.values()] };
}

/** The former getPreviousBests pass over every set and log. */
function bestsPerRow(exerciseIds: string[], sets: SetRow[], logs: LogRow[]): Record<string, PreviousBests> {
  const result: Record<string, PreviousBests> = {};
  for (const id of exerciseIds) result[id] = { maxWeightKg: null, maxE1rm: null, maxDurationMin: null, maxSpeedKmh: null };
  for (const s of sets) {
    const best = result[s.exerciseId];
    if (!best) continue;
    if (s.weightKg > 0) best.maxWeightKg = Math.max(best.maxWeightKg ?? 0, s.weightKg);
    const e1rm = epley1RM(s.weightKg, s.reps);
    if (e1rm > 0) best.maxE1rm = Math.max(best.maxE1rm ?? 0, e1rm);
  }
  for (const l of logs) {
    const best = result[l.exerciseId];
    if (!best) continue;
    best.maxDurationMin = Math.max(best.maxDurationMin ?? 0, l.durationMin);
    best.maxSpeedKmh = Math.max(best.maxSpeedKmh ?? 0, l.speedKmh);
  }
  return result;
}

describe("skillXpFromGroups", () => {
  it("matches accumulateSkillXp over one entry per set and log", () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const r = rng(seed);
      const sets = randomSets(r, Math.floor(r() * 400));
      const logs = randomLogs(r, Math.floor(r() * 120));
      const { strength, cardio } = groupForXp(sets, logs);
      expect(skillXpFromGroups(strength, cardio), `seed ${seed}`).toEqual(accumulateSkillXp(sets, logs));
    }
  });

  it("is all zeros with no logs", () => {
    expect(skillXpFromGroups([], [])).toEqual(accumulateSkillXp([], []));
  });

  it("counts a repeated set once per set", () => {
    const set = { muscleGroup: "legs" as const, weightKg: 100, reps: 5 };
    expect(skillXpFromGroups([{ ...set, sets: 3 }], []).legs).toBe(accumulateSkillXp([set, set, set], []).legs);
  });
});

describe("previousBestsFromGroups", () => {
  it("matches the max over every set and log", () => {
    const exerciseIds = ["e0", "e1", "e2", "e3", "e4", "c0", "c1", "c2", "missing"];
    for (let seed = 1; seed <= 300; seed += 1) {
      const r = rng(seed);
      const sets = randomSets(r, Math.floor(r() * 300));
      const logs = randomLogs(r, Math.floor(r() * 80));
      const { strength, cardio } = groupForBests(sets, logs);
      expect(previousBestsFromGroups(exerciseIds, strength, cardio), `seed ${seed}`).toEqual(
        bestsPerRow(exerciseIds, sets, logs),
      );
    }
  });

  it("keeps bodyweight-only exercises without weight or 1RM records", () => {
    const bests = previousBestsFromGroups(["pullup"], [{ exerciseId: "pullup", reps: 10, maxWeightKg: null }], []);
    expect(bests.pullup).toEqual({ maxWeightKg: null, maxE1rm: null, maxDurationMin: null, maxSpeedKmh: null });
  });
});
