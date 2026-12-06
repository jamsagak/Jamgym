/** Daily watch metrics, the recovery hint and the coach's body/watch summary (no profile imports: no cycles). */
import { getDb, type DbExecutor } from "@/db/client";
import { addDays } from "@/domain/dates";
import { weightTrend, type WeightTrend } from "@/domain/health";
import { recoveryHint, type RecoveryHint } from "@/domain/recovery";
import { today } from "../clock";
import { getDailyMetricsBetween, listWeightLogs } from "./repository";

export interface DayMetrics {
  date: string;
  steps: number | null;
  sleepMinutes: number | null;
  restingHr: number | null;
  activeMinutes: number | null;
}

/** The last `days` days ending today, one entry per day (null = no data). */
export async function getRecentDailyMetrics(userId: string, days = 7, date: string = today(), db: DbExecutor = getDb()): Promise<DayMetrics[]> {
  const start = addDays(date, -(days - 1));
  const rows = await getDailyMetricsBetween(db, userId, start, date);
  const byDate = new Map(rows.map((r) => [r.date, r]));
  return Array.from({ length: days }, (_, i) => {
    const d = addDays(start, i);
    const r = byDate.get(d);
    return {
      date: d,
      steps: r?.steps ?? null,
      sleepMinutes: r?.sleepMinutes ?? null,
      restingHr: r?.restingHr ?? null,
      activeMinutes: r?.activeMinutes ?? null,
    };
  });
}

/** Today's recovery hint (null without today's sleep or resting HR). */
export async function getRecoveryHint(userId: string, date: string = today(), db: DbExecutor = getDb()): Promise<RecoveryHint | null> {
  const rows = await getDailyMetricsBetween(db, userId, addDays(date, -14), date);
  return recoveryHint({ today: date, days: rows.map((r) => ({ date: r.date, sleepMinutes: r.sleepMinutes, restingHr: r.restingHr })) });
}

export interface WatchSummaryForCoach {
  weightTrend: WeightTrend | null;
  /** Last 7 days (oldest first); null values = no data that day. */
  last7Days: DayMetrics[];
  recovery: RecoveryHint | null;
}

/** Compact watch/body context for the coach's athlete summary. */
export async function getWatchSummary(userId: string, date: string = today(), db: DbExecutor = getDb()): Promise<WatchSummaryForCoach> {
  const [weights, last7Days, recovery] = await Promise.all([
    listWeightLogs(db, userId, addDays(date, -90)),
    getRecentDailyMetrics(userId, 7, date, db),
    getRecoveryHint(userId, date, db),
  ]);
  return { weightTrend: weightTrend(weights), last7Days, recovery };
}
