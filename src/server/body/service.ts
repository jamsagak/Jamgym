/**
 * Body section: weigh-ins (manual or from the watch), daily watch metrics (steps, sleep,
 * resting HR, active minutes), the recovery hint and recent watch workouts. Every
 * function takes the user id from the caller's session.
 */
import { and, desc, eq } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { bodyWeightLogs, cardioLogs, exercises, workouts } from "@/db/schema";
import { addDays } from "@/domain/dates";
import { currentBodyweightKg, weightTrend, type WeightTrend } from "@/domain/health";
import type { RecoveryHint } from "@/domain/recovery";
import { guidelinesForProfile } from "../athlete/service";
import { ensureProfileRow } from "../athlete/repository";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { logBodyWeightSchema, updateBodyWeightSchema, type LogBodyWeightInput, type UpdateBodyWeightInput } from "../schemas";
import { syncProfileWeight } from "./currentWeight";
import { getRecentDailyMetrics, getRecoveryHint, type DayMetrics } from "./metrics";
import { countWeightLogs, listWeightLogs } from "./repository";

export type { DayMetrics };

export { syncProfileWeight };

export async function logBodyWeight(userId: string, raw: LogBodyWeightInput) {
  const input = logBodyWeightSchema.parse(raw);
  const date = today();
  const measuredOn = input.measuredOn ?? date;
  if (measuredOn > date) throw new UserFacingError("No puedes registrar un peso en el futuro.");
  const db = getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(bodyWeightLogs)
      .values({ userId, measuredOn, weightKg: input.weightKg, source: "manual" })
      .returning({ id: bodyWeightLogs.id, measuredOn: bodyWeightLogs.measuredOn, weightKg: bodyWeightLogs.weightKg });
    await syncProfileWeight(tx, userId);
    return row!;
  });
}

/**
 * Corrects a weigh-in (a typo would otherwise drive calories, the trend and the coach). Only the
 * owner's rows are touched; the profile copy follows the latest weigh-in afterwards.
 */
export async function updateBodyWeight(userId: string, raw: UpdateBodyWeightInput) {
  const input = updateBodyWeightSchema.parse(raw);
  if (input.measuredOn > today()) throw new UserFacingError("No puedes registrar un peso en el futuro.");
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(bodyWeightLogs)
      .set({ weightKg: input.weightKg, measuredOn: input.measuredOn })
      .where(and(eq(bodyWeightLogs.id, input.id), eq(bodyWeightLogs.userId, userId)))
      .returning({ id: bodyWeightLogs.id, measuredOn: bodyWeightLogs.measuredOn, weightKg: bodyWeightLogs.weightKg });
    if (!row) throw new UserFacingError("Ese registro de peso ya no existe.");
    await syncProfileWeight(tx, userId);
    return row;
  });
}

/**
 * Deletes a weigh-in. The last one left cannot go (the plan needs a body weight): correct it
 * instead. Returns false when it was already gone.
 */
export async function deleteBodyWeight(userId: string, id: string): Promise<boolean> {
  const weighInId = updateBodyWeightSchema.shape.id.parse(id);
  return getDb().transaction(async (tx) => {
    const mine = await tx
      .select({ id: bodyWeightLogs.id })
      .from(bodyWeightLogs)
      .where(eq(bodyWeightLogs.userId, userId))
      .for("update");
    if (!mine.some((r) => r.id === weighInId)) return false;
    if (mine.length === 1) throw new UserFacingError("Es tu único registro de peso: corrígelo en lugar de borrarlo.");
    await tx.delete(bodyWeightLogs).where(and(eq(bodyWeightLogs.id, weighInId), eq(bodyWeightLogs.userId, userId)));
    await syncProfileWeight(tx, userId);
    return true;
  });
}

export interface WatchWorkout {
  workoutId: string;
  performedOn: string;
  title: string;
  notes: string;
  exerciseName: string | null;
  durationMin: number | null;
  distanceKm: number | null;
  avgHeartRate: number | null;
}

export async function listWatchWorkouts(userId: string, limit = 5, db: DbExecutor = getDb()): Promise<WatchWorkout[]> {
  return db
    .select({
      workoutId: workouts.id,
      performedOn: workouts.performedOn,
      title: workouts.title,
      notes: workouts.notes,
      exerciseName: exercises.name,
      durationMin: cardioLogs.durationMin,
      distanceKm: cardioLogs.distanceKm,
      avgHeartRate: cardioLogs.avgHeartRate,
    })
    .from(workouts)
    .leftJoin(cardioLogs, eq(cardioLogs.workoutId, workouts.id))
    .leftJoin(exercises, eq(exercises.id, cardioLogs.exerciseId))
    .where(and(eq(workouts.userId, userId), eq(workouts.source, "google_health")))
    .orderBy(desc(workouts.performedOn), desc(workouts.createdAt))
    .limit(limit);
}

export interface BodyOverview {
  today: string;
  weights: { id: string; measuredOn: string; weightKg: number; source: "manual" | "google_health" }[];
  trend: WeightTrend | null;
  targetWeightKg: number | null;
  /** Recommended weight band (body-fat range when known, else the healthy BMI range). */
  targetBand: { min: number; max: number; label: string } | null;
  last7: DayMetrics[];
  recovery: RecoveryHint | null;
  watchWorkouts: WatchWorkout[];
  /** False with a single weigh-in left: it can only be corrected (see deleteBodyWeight). */
  canDeleteWeighIn: boolean;
}

export async function getBodyOverview(userId: string): Promise<BodyOverview> {
  const db = getDb();
  const date = today();
  const [profile, weights, last7, recovery, watchWorkouts, weighInCount] = await Promise.all([
    ensureProfileRow(db, userId),
    listWeightLogs(db, userId, addDays(date, -365)),
    getRecentDailyMetrics(userId, 7, date, db),
    getRecoveryHint(userId, date, db),
    listWatchWorkouts(userId, 5, db),
    // The history above covers one year; older weigh-ins still count for deleting.
    countWeightLogs(db, userId),
  ]);
  // The latest weigh-in drives the guidelines (weights are sorted oldest first).
  const latestKg = currentBodyweightKg(weights.at(-1)?.weightKg ?? null, profile.bodyweightKg);
  const rec = guidelinesForProfile({ ...profile, bodyweightKg: latestKg }, date).weightRecommendation;
  const band = rec.bodyFat ?? rec.healthy;
  return {
    today: date,
    weights: weights.map(({ id, measuredOn, weightKg, source }) => ({ id, measuredOn, weightKg, source })),
    trend: weightTrend(weights),
    targetWeightKg: profile.targetWeightKg,
    targetBand: band ? { min: band.min, max: band.max, label: band.label } : null,
    last7,
    recovery,
    watchWorkouts,
    canDeleteWeighIn: weighInCount > 1,
  };
}

