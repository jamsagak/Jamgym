/** Queries over body weight logs and daily watch metrics, always scoped by user. */
import { and, asc, between, count, desc, eq, gte, isNotNull } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { bodyWeightLogs, dailyMetrics, type DailyMetricsRow } from "@/db/schema";

export async function getDailyMetricsBetween(db: DbExecutor, userId: string, start: string, end: string): Promise<DailyMetricsRow[]> {
  return db
    .select()
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, userId), between(dailyMetrics.date, start, end)))
    .orderBy(asc(dailyMetrics.date));
}

/** Steps per day of [start, end] when the athlete has any steps data since `since`; null otherwise. */
export async function getStepsForMissions(
  db: DbExecutor,
  userId: string,
  start: string,
  end: string,
  since: string,
): Promise<number[] | null> {
  const [any] = await db
    .select({ id: dailyMetrics.id })
    .from(dailyMetrics)
    .where(and(eq(dailyMetrics.userId, userId), gte(dailyMetrics.date, since), isNotNull(dailyMetrics.steps)))
    .limit(1);
  if (!any) return null;
  const rows = await getDailyMetricsBetween(db, userId, start, end);
  return rows.map((r) => r.steps ?? 0);
}

/** All of the user's weigh-ins, whatever their date. */
export async function countWeightLogs(db: DbExecutor, userId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(bodyWeightLogs).where(eq(bodyWeightLogs.userId, userId));
  return row?.n ?? 0;
}

export async function listWeightLogs(db: DbExecutor, userId: string, since?: string) {
  return db
    .select({
      id: bodyWeightLogs.id,
      measuredOn: bodyWeightLogs.measuredOn,
      weightKg: bodyWeightLogs.weightKg,
      source: bodyWeightLogs.source,
      createdAt: bodyWeightLogs.createdAt,
    })
    .from(bodyWeightLogs)
    .where(and(eq(bodyWeightLogs.userId, userId), since ? gte(bodyWeightLogs.measuredOn, since) : undefined))
    .orderBy(asc(bodyWeightLogs.measuredOn), asc(bodyWeightLogs.createdAt));
}

export async function getLatestWeightLog(db: DbExecutor, userId: string) {
  const [row] = await db
    .select({ measuredOn: bodyWeightLogs.measuredOn, weightKg: bodyWeightLogs.weightKg })
    .from(bodyWeightLogs)
    .where(eq(bodyWeightLogs.userId, userId))
    .orderBy(desc(bodyWeightLogs.measuredOn), desc(bodyWeightLogs.createdAt))
    .limit(1);
  return row ?? null;
}
