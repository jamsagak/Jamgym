/**
 * Body section: weigh-ins (manual or from the watch), daily watch metrics (steps, sleep,
 * resting HR, active minutes), the recovery hint and recent watch workouts. Every
 * function takes the user id from the caller's session.
 */
import { and, desc, eq } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { athleteProfile, bodyWeightLogs, cardioLogs, exercises, workouts } from "@/db/schema";
import { addDays } from "@/domain/dates";
import { weightTrend, type WeightTrend } from "@/domain/health";
import type { RecoveryHint } from "@/domain/recovery";
import { guidelinesForProfile } from "../athlete/service";
import { ensureProfileRow } from "../athlete/repository";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { logBodyWeightSchema, type LogBodyWeightInput } from "../schemas";
import { getRecentDailyMetrics, getRecoveryHint, type DayMetrics } from "./metrics";
import { getLatestWeightLog, listWeightLogs } from "./repository";

export type { DayMetrics };

/** Keeps the profile's bodyweight (used by the guidelines) equal to the latest weigh-in. */
export async function syncProfileWeight(db: DbExecutor, userId: string): Promise<void> {
  const latest = await getLatestWeightLog(db, userId);
  if (!latest) return;
  await ensureProfileRow(db, userId);
  await db
    .update(athleteProfile)
    .set({ bodyweightKg: latest.weightKg, updatedAt: new Date() })
    .where(eq(athleteProfile.userId, userId));
}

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
}

export async function getBodyOverview(userId: string): Promise<BodyOverview> {
  const db = getDb();
  const date = today();
  const [profile, weights, last7, recovery, watchWorkouts] = await Promise.all([
    ensureProfileRow(db, userId),
    listWeightLogs(db, userId, addDays(date, -365)),
    getRecentDailyMetrics(userId, 7, date, db),
    getRecoveryHint(userId, date, db),
    listWatchWorkouts(userId, 5, db),
  ]);
  const rec = guidelinesForProfile(profile, date).weightRecommendation;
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
  };
}

