/**
 * Google Health → app sync. Reads each data type since its own cursor (first sync: the
 * last 30 days), maps it with the pure rules in domain/health.ts and writes through the
 * services (watch workouts go through the same XP/achievement path as app logs).
 *
 * Failure handling: a failing data type keeps its cursor and the others still advance; an
 * expired or revoked refresh token marks the connection as "reconnect" and stops (never
 * throws to the caller); 429/503 are retried by the API client.
 */
import { and, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { bodyWeightLogs, dailyMetrics, exercises } from "@/db/schema";
import { addDays } from "@/domain/dates";
import {
  CARDIO_TYPE_TO_SLUG,
  HEALTH_DATA_TYPES,
  WATCH_STRENGTH_TITLE,
  activeMinutesByDate,
  findAppDuplicate,
  mapExerciseSession,
  restingHrByDate,
  sleepMinutesByDate,
  stepsByDate,
  strengthSessionNote,
  weightEntries,
  type AppLogCandidate,
  type HealthDataType,
  type HealthTypeSummary,
  type WatchSession,
} from "@/domain/health";
import { missionAchievements } from "@/domain/missions";
import { syncProfileWeight } from "../body/service";
import { today } from "../clock";
import { awardAchievements, getWeeklyMissions } from "../gamification/service";
import { getOAuthTokens, saveOAuthTokens } from "../users/oauthTokens";
import { importWatchWorkout, linkWatchSession } from "../workouts/service";
import { getAppLogCandidates, getKnownExternalIds } from "../workouts/repository";
import { GoogleHealthApi, HealthApiError, type AccessTokenProvider } from "./api";
import {
  AUTO_SYNC_INTERVAL_MS,
  FIRST_SYNC_DAYS,
  HEALTH_PROVIDER,
  MANUAL_SYNC_INTERVAL_MS,
  SCOPE_FOR_TYPE,
} from "./config";
import { claimSyncSlot, finishSync, getHealthConnectionRow, markNeedsReconnect } from "./connection";
import { HealthAuthError, refreshAccessToken, type FetchFn } from "./oauth";

export interface SyncDeps {
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  backoffMs?: number;
  now?: () => Date;
}

export type SyncStatus = "ok" | "partial" | "reconnect" | "not_connected" | "throttled";

export interface SyncResult {
  status: SyncStatus;
  summary: Partial<Record<HealthDataType, HealthTypeSummary>>;
  lastSyncAt: string | null;
  /** Achievements unlocked by imported workouts or the steps mission. */
  unlocked: { code: string; title: string; xp: number }[];
}

/** Oldest date a sync may read (keeps the work bounded after long gaps). */
const MAX_LOOKBACK_DAYS = 90;

function friendlyError(error: unknown): string {
  if (error instanceof HealthApiError) {
    if (error.reason === "ACCOUNT_NOT_LINKED") {
      return "Tu cuenta de Google no tiene Google Health activado: abre la app Google Health en el celular e inicia sesión.";
    }
    if (error.status === 403) return "Google Health no da permiso para leer estos datos.";
    if (error.status === 429) return "Google Health está limitando las peticiones: se reintentará más tarde.";
  }
  return "No se pudieron leer estos datos ahora: se reintentará en la próxima sincronización.";
}

/** Refreshes the access token when it is about to expire and persists the new one. */
function tokenProvider(
  userId: string,
  initial: { accessToken: string | null; refreshToken: string | null; expiresAt: Date | null; scope: string },
  deps: Required<Pick<SyncDeps, "now">> & SyncDeps,
): AccessTokenProvider {
  let current = initial;
  return {
    async get(force = false) {
      const fresh = current.expiresAt && current.expiresAt.getTime() - deps.now().getTime() > 60_000;
      if (!force && current.accessToken && fresh) return current.accessToken;
      if (!current.refreshToken) throw new HealthAuthError();
      const refreshed = await refreshAccessToken(current.refreshToken, deps.fetch, deps.now());
      current = {
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken ?? current.refreshToken,
        expiresAt: refreshed.expiresAt,
        scope: refreshed.scope || current.scope,
      };
      await saveOAuthTokens(userId, HEALTH_PROVIDER, current);
      return refreshed.accessToken;
    },
  };
}

async function upsertDailyColumn(
  userId: string,
  column: "steps" | "restingHr" | "sleepMinutes" | "activeMinutes",
  values: Map<string, number>,
): Promise<number> {
  if (values.size === 0) return 0;
  const rows = [...values].map(([date, value]) => ({ userId, date, [column]: value, source: "google_health" as const }));
  const target = dailyMetrics[column];
  await getDb()
    .insert(dailyMetrics)
    .values(rows)
    .onConflictDoUpdate({
      target: [dailyMetrics.userId, dailyMetrics.date],
      // Only this column: the other data types keep their values.
      set: { [column]: sql.raw(`excluded."${target.name}"`), updatedAt: new Date() },
    });
  return values.size;
}

interface ExerciseOutcome extends HealthTypeSummary {
  unlocked: SyncResult["unlocked"];
}

async function syncExercise(userId: string, api: GoogleHealthApi, start: string, date: string): Promise<ExerciseOutcome> {
  const points = await api.reconcile("exercise", `exercise.interval.civil_start_time >= "${start}T00:00:00"`, 25);
  const mapped = points.map(mapExerciseSession);
  const sessions = mapped
    .filter((m): m is WatchSession => !("skip" in m))
    .filter((s) => s.performedOn <= date)
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  let skipped = mapped.length - sessions.length;

  const db = getDb();
  const [known, candidates, seeded] = await Promise.all([
    getKnownExternalIds(db, userId),
    getAppLogCandidates(db, userId, addDays(start, -1), date) as Promise<AppLogCandidate[]>,
    db
      .select({ id: exercises.id, slug: exercises.slug })
      .from(exercises)
      .where(and(isNull(exercises.ownerUserId), inArray(exercises.slug, [...new Set(Object.values(CARDIO_TYPE_TO_SLUG))]))),
  ]);
  const exerciseIdBySlug = new Map(seeded.map((e) => [e.slug, e.id]));

  let imported = 0;
  let linked = 0;
  const unlocked: SyncResult["unlocked"] = [];
  for (const session of sessions) {
    if (known.has(session.externalId)) continue;
    const duplicate = findAppDuplicate(session, candidates);
    if (duplicate) {
      await linkWatchSession(
        userId,
        duplicate.kind === "cardio" ? { kind: "cardio", cardioLogId: duplicate.id } : { kind: "workout", workoutId: duplicate.workoutId },
        session.externalId,
      );
      candidates.splice(candidates.indexOf(duplicate), 1);
      known.add(session.externalId);
      linked += 1;
      continue;
    }
    let result;
    if (session.kind === "cardio") {
      const exerciseId = exerciseIdBySlug.get(session.exerciseSlug);
      if (!exerciseId) {
        skipped += 1;
        continue;
      }
      result = await importWatchWorkout(userId, {
        externalId: session.externalId,
        performedOn: session.performedOn,
        title: "",
        notes: "",
        cardio: {
          exerciseId,
          durationMin: session.durationMin,
          speedKmh: session.speedKmh,
          distanceKm: session.distanceKm,
          avgHeartRate: session.avgHeartRate,
          loggedAt: session.endAt,
        },
      });
    } else {
      result = await importWatchWorkout(userId, {
        externalId: session.externalId,
        performedOn: session.performedOn,
        title: WATCH_STRENGTH_TITLE,
        notes: strengthSessionNote(session),
      });
    }
    known.add(session.externalId);
    if (result) {
      imported += 1;
      unlocked.push(...result.unlocked.map(({ code, title, xp }) => ({ code, title, xp })));
    }
  }
  return { ok: true, imported, skipped, linked, unlocked };
}

async function syncWeight(userId: string, api: GoogleHealthApi, start: string): Promise<HealthTypeSummary> {
  const points = await api.reconcile("weight", `weight.sample_time.civil_time >= "${start}T00:00:00"`);
  const entries = weightEntries(points);
  if (entries.length === 0) return { ok: true, imported: 0 };
  const inserted = await getDb()
    .insert(bodyWeightLogs)
    .values(entries.map((e) => ({ userId, measuredOn: e.measuredOn, weightKg: e.weightKg, source: "google_health" as const, externalId: e.externalId })))
    .onConflictDoNothing({ target: [bodyWeightLogs.userId, bodyWeightLogs.source, bodyWeightLogs.externalId] })
    .returning({ id: bodyWeightLogs.id });
  if (inserted.length) await syncProfileWeight(getDb(), userId);
  return { ok: true, imported: inserted.length };
}

/**
 * Syncs one user. `trigger: "auto"` runs at most once per hour (opening the app);
 * "manual" ("Sincronizar ahora") at most once per minute. Never throws for Google errors.
 */
export async function syncGoogleHealth(userId: string, trigger: "auto" | "manual", rawDeps: SyncDeps = {}): Promise<SyncResult> {
  const deps = { ...rawDeps, now: rawDeps.now ?? (() => new Date()) };
  const empty = (status: SyncStatus, lastSyncAt: Date | null = null): SyncResult => ({
    status,
    summary: {},
    lastSyncAt: lastSyncAt?.toISOString() ?? null,
    unlocked: [],
  });

  const [connection, tokens] = await Promise.all([getHealthConnectionRow(userId), getOAuthTokens(userId, HEALTH_PROVIDER)]);
  if (!connection) return empty("not_connected");
  if (connection.status === "reconnect") return empty("reconnect", connection.lastSyncAt);
  if (!tokens?.refreshToken) {
    await markNeedsReconnect(userId, "Vuelve a conectar Google Health.");
    return empty("reconnect", connection.lastSyncAt);
  }
  const claimed = await claimSyncSlot(userId, trigger === "auto" ? AUTO_SYNC_INTERVAL_MS : MANUAL_SYNC_INTERVAL_MS, deps.now());
  if (!claimed) return empty("throttled", connection.lastSyncAt);

  const api = new GoogleHealthApi(tokenProvider(userId, tokens, deps), { fetch: deps.fetch, sleep: deps.sleep, backoffMs: deps.backoffMs });
  const date = today(deps.now());
  const granted = new Set(tokens.scope.split(/\s+/));
  const cursors = { ...claimed.cursors };
  const summary: SyncResult["summary"] = {};
  const unlocked: SyncResult["unlocked"] = [];
  const floor = addDays(date, -MAX_LOOKBACK_DAYS);
  let needsReconnect = false;

  for (const type of HEALTH_DATA_TYPES) {
    if (!granted.has(SCOPE_FOR_TYPE[type])) {
      summary[type] = { ok: false, imported: 0, error: "Sin permiso: vuelve a conectar y marca este tipo de datos." };
      continue;
    }
    // Re-read the cursor's day too: daily totals of the last synced day were partial.
    const cursor = cursors[type];
    const start = [cursor ? addDays(cursor, -1) : addDays(date, -FIRST_SYNC_DAYS), floor].sort().at(-1)!;
    try {
      switch (type) {
        case "exercise": {
          const outcome = await syncExercise(userId, api, start, date);
          unlocked.push(...outcome.unlocked);
          summary.exercise = { ok: true, imported: outcome.imported, skipped: outcome.skipped, linked: outcome.linked };
          break;
        }
        case "steps":
          summary.steps = {
            ok: true,
            imported: await upsertDailyColumn(userId, "steps", stepsByDate(await api.dailyRollUp("steps", start, date, { maxRangeDays: 90, pageSize: 90 }))),
          };
          break;
        case "activeMinutes":
          summary.activeMinutes = {
            ok: true,
            imported: await upsertDailyColumn(
              userId,
              "activeMinutes",
              activeMinutesByDate(await api.dailyRollUp("active-minutes", start, date, { maxRangeDays: 14, pageSize: 14 })),
            ),
          };
          break;
        case "restingHr":
          summary.restingHr = {
            ok: true,
            imported: await upsertDailyColumn(
              userId,
              "restingHr",
              restingHrByDate(await api.reconcile("daily-resting-heart-rate", `daily_resting_heart_rate.date >= "${start}"`)),
            ),
          };
          break;
        case "sleep":
          summary.sleep = {
            ok: true,
            imported: await upsertDailyColumn(
              userId,
              "sleepMinutes",
              sleepMinutesByDate(await api.reconcile("sleep", `sleep.interval.civil_end_time >= "${start}T00:00:00"`, 25)),
            ),
          };
          break;
        case "weight":
          summary.weight = await syncWeight(userId, api, start);
          break;
      }
      cursors[type] = date;
    } catch (error) {
      if (error instanceof HealthAuthError) {
        needsReconnect = true;
        break;
      }
      console.error(`[google-health] ${type} sync failed for a user:`, error instanceof Error ? error.message : error);
      summary[type] = { ok: false, imported: 0, error: friendlyError(error) };
    }
  }

  // Steps can complete this week's steps mission (no workout involved).
  if (summary.steps?.ok) {
    const { weekKey, missions } = await getWeeklyMissions(userId, date);
    const missionUnlocked = await awardAchievements(getDb(), userId, missionAchievements(weekKey, missions, date), null);
    unlocked.push(...missionUnlocked.map(({ code, title, xp }) => ({ code, title, xp })));
  }

  const anyOk = Object.values(summary).some((s) => s?.ok);
  const lastSyncAt = anyOk ? deps.now() : connection.lastSyncAt;
  const firstError = Object.values(summary).find((s) => s && !s.ok)?.error ?? null;
  await finishSync(userId, { cursors, summary, lastError: firstError, ...(anyOk ? { lastSyncAt: deps.now() } : {}) });
  if (needsReconnect) {
    await markNeedsReconnect(userId, "Google Health pide que vuelvas a conectar tu cuenta.");
    return { status: "reconnect", summary, lastSyncAt: lastSyncAt?.toISOString() ?? null, unlocked };
  }
  const allOk = HEALTH_DATA_TYPES.every((t) => summary[t]?.ok);
  return { status: allOk ? "ok" : "partial", summary, lastSyncAt: lastSyncAt?.toISOString() ?? null, unlocked };
}
