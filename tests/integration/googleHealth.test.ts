/**
 * Google Health sync against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped) with a mocked HTTP layer: Google is never called. The fake serves
 * fixtures shaped like the documented responses (tests/fixtures/google-health) and covers
 * token refresh, 401, 429 retries, pagination, rollup range chunking, partial failures,
 * revoked tokens, re-sync idempotency, dedup against app logs and user isolation.
 */
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestUser, onDate, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;
const ALL_SCOPES = [
  "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
  "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
  "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
].join(" ");

const fixture = (name: string): unknown => JSON.parse(readFileSync(`tests/fixtures/google-health/${name}.json`, "utf8"));
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const at = (iso: string) => () => new Date(iso);

type RouteKey = "token" | "revoke" | "exercise" | "steps" | "active-minutes" | "daily-resting-heart-rate" | "sleep" | "weight";

interface Call {
  key: RouteKey;
  url: URL;
  body: string;
  auth: string | null;
}

/** In-memory Google: token, revoke and Health API endpoints. */
class FakeGoogle {
  calls: Call[] = [];
  refreshFails = false;
  private once = new Map<RouteKey, Response[]>();
  private always = new Map<RouteKey, () => Response>();

  failOnce(key: RouteKey, status: number, fixtureName: string) {
    this.once.set(key, [...(this.once.get(key) ?? []), json(status, fixture(fixtureName))]);
  }
  failAlways(key: RouteKey, status: number, fixtureName: string) {
    this.always.set(key, () => json(status, fixture(fixtureName)));
  }
  reset() {
    this.once.clear();
    this.always.clear();
    this.refreshFails = false;
  }
  count(key: RouteKey) {
    return this.calls.filter((c) => c.key === key).length;
  }

  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const body = typeof init.body === "string" ? init.body : "";
    const headers = new Headers(init.headers);
    const key: RouteKey =
      url.host === "oauth2.googleapis.com"
        ? url.pathname === "/revoke"
          ? "revoke"
          : "token"
        : (url.pathname.match(/dataTypes\/([^/]+)\/dataPoints/)?.[1] as RouteKey);
    if (!key) throw new Error(`unexpected request ${url}`);
    this.calls.push({ key, url, body, auth: headers.get("authorization") });

    const queued = this.once.get(key);
    if (queued?.length) return queued.shift()!;
    const permanent = this.always.get(key);
    if (permanent) return permanent();

    switch (key) {
      case "token":
        return this.refreshFails ? json(400, fixture("error-invalid-grant")) : json(200, fixture("token-refresh"));
      case "revoke":
        return new Response("", { status: 200 });
      case "exercise": {
        const page1 = fixture("exercise-reconcile-page1") as { nextPageToken: string };
        return json(200, url.searchParams.get("pageToken") === page1.nextPageToken ? fixture("exercise-reconcile-page2") : page1);
      }
      case "steps":
      case "active-minutes": {
        // dailyRollUp: only the days inside the requested [start, end) range.
        const { range } = JSON.parse(body) as { range: { start: { date: Ymd }; end: { date: Ymd } } };
        const all = fixture(`${key}-daily-rollup`) as { rollupDataPoints: { civilStartTime: { date: Ymd } }[] };
        const inRange = all.rollupDataPoints.filter((p) => ymd(p.civilStartTime.date) >= ymd(range.start.date) && ymd(p.civilStartTime.date) < ymd(range.end.date));
        return json(200, { rollupDataPoints: inRange });
      }
      default:
        return json(200, fixture(`${key}-reconcile`));
    }
  };
}

type Ymd = { year: number; month: number; day: number };
const ymd = (d: Ymd) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;

describe.skipIf(!TEST_URL)("Google Health sync (mocked Google, real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let health: typeof import("@/server/health/sync");
  let connection: typeof import("@/server/health/connection");
  let tokens: typeof import("@/server/users/oauthTokens");
  let body: typeof import("@/server/body/service");
  let metrics: typeof import("@/server/body/metrics");
  let workouts: typeof import("@/server/workouts/service");
  let exercises: typeof import("@/server/exercises/service");
  let gamification: typeof import("@/server/gamification/service");
  let athlete: typeof import("@/server/athlete/service");

  const google = new FakeGoogle();
  const sleeps: number[] = [];
  const deps = (now: string) => ({ fetch: google.fetch as typeof fetch, sleep: async (ms: number) => void sleeps.push(ms), backoffMs: 1, now: at(now) });

  let a = "";
  let b = "";
  let xpBefore = 0;

  const countRows = async (query: string) => Number((await db.execute<{ n: string }>(sql.raw(query)))[0]!.n);

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    process.env.TOKEN_ENCRYPTION_KEY = "integration-test-key-not-a-secret";
    process.env.AUTH_GOOGLE_ID = "test-client.apps.googleusercontent.com";
    process.env.AUTH_GOOGLE_SECRET = "test-client-secret";
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    await (await import("@/db/seed")).seed();
    a = await createTestUser("watch.a@example.com");
    b = await createTestUser("watch.b@example.com");

    schema = await import("@/db/schema");
    health = await import("@/server/health/sync");
    connection = await import("@/server/health/connection");
    tokens = await import("@/server/users/oauthTokens");
    body = await import("@/server/body/service");
    metrics = await import("@/server/body/metrics");
    workouts = await import("@/server/workouts/service");
    exercises = await import("@/server/exercises/service");
    gamification = await import("@/server/gamification/service");
    athlete = await import("@/server/athlete/service");

    // A logged the treadmill walk in the app too (saved 5 min after the watch session ended).
    const [walk] = await exercises.findExercises(a, "caminata en cinta");
    const logged = await onDate("2026-12-03", () =>
      workouts.logWorkout(a, {
        performedOn: "2026-12-03",
        cardio: [{ exerciseId: walk!.id, durationMin: 40, speedKmh: 5.4, inclinePct: 2 }],
      }),
    );
    await db.execute(sql`update cardio_logs set logged_at = '2026-12-03T18:45:00Z' where workout_id = ${logged.workoutId}`);
    xpBefore = (await gamification.getPlayerLevel(a)).xp;

    // A connected Google Health; the stored access token has already expired.
    await connection.saveHealthConnection(a, {
      accessToken: "ya29.test-expired-access-token",
      refreshToken: "1//test-refresh-token",
      expiresAt: new Date("2026-12-06T11:00:00Z"),
      scope: ALL_SCOPES,
    });
  });

  afterAll(async () => {
    await closeDb?.();
  });

  it("first sync: refreshes the token, pages through sessions and imports the last 30 days", async () => {
    const result = await health.syncGoogleHealth(a, "manual", deps("2026-12-06T12:00:00Z"));
    expect(result.status).toBe("ok");
    expect(result.summary.exercise).toEqual({ ok: true, imported: 3, skipped: 1, linked: 1 });
    expect(result.summary.steps).toEqual({ ok: true, imported: 7 });
    expect(result.summary.activeMinutes).toEqual({ ok: true, imported: 7 });
    expect(result.summary.restingHr).toEqual({ ok: true, imported: 14 });
    expect(result.summary.sleep).toEqual({ ok: true, imported: 2 });
    expect(result.summary.weight).toEqual({ ok: true, imported: 2 });

    // Token refreshed once and persisted (encrypted); API calls use the new token.
    expect(google.count("token")).toBe(1);
    expect(new URLSearchParams(google.calls.find((c) => c.key === "token")!.body).get("grant_type")).toBe("refresh_token");
    expect((await tokens.getOAuthTokens(a, "google_health"))?.accessToken).toBe("ya29.test-refreshed-access-token");
    expect(google.calls.filter((c) => c.key !== "token").every((c) => c.auth === "Bearer ya29.test-refreshed-access-token")).toBe(true);

    // Pagination: two pages of sessions; the filter starts 30 days back.
    const exerciseCalls = google.calls.filter((c) => c.key === "exercise");
    expect(exerciseCalls).toHaveLength(2);
    expect(exerciseCalls[0]!.url.searchParams.get("filter")).toBe('exercise.interval.civil_start_time >= "2026-11-06T00:00:00"');
    expect(exerciseCalls[0]!.url.searchParams.get("pageSize")).toBe("25");
    expect(exerciseCalls[1]!.url.searchParams.get("pageToken")).toBe("Xm5h-6L0viZxIlRuWjx5bmvy98zj85uG34tuMn16mu2pntsnZI32iqhq");
    // active-minutes rollups are limited to 14-day ranges: 31 days → 3 requests.
    const activeRanges = google.calls
      .filter((c) => c.key === "active-minutes")
      .map((c) => JSON.parse(c.body) as { range: { start: { date: Ymd }; end: { date: Ymd } }; pageSize: number });
    expect(activeRanges.map((r) => [ymd(r.range.start.date), ymd(r.range.end.date)])).toEqual([
      ["2026-11-06", "2026-11-20"],
      ["2026-11-20", "2026-12-04"],
      ["2026-12-04", "2026-12-07"],
    ]);
    expect(activeRanges.every((r) => r.pageSize === 14)).toBe(true);
  });

  it("imports watch cardio as workouts with the Reloj source, distance, speed and heart rate", async () => {
    const [run] = await exercises.findExercises(a, "correr en cinta");
    const history = await workouts.getExerciseHistory(a, run!.id);
    expect(history.type).toBe("cardio");
    expect(history.sessions[0]).toMatchObject({
      performedOn: "2026-12-02",
      durationMin: 30,
      distanceKm: 5,
      speedKmh: 10,
      avgHeartRate: 148,
      source: "google_health",
    });
    const [elliptical] = await exercises.findExercises(a, "elíptica");
    expect((await workouts.getExerciseHistory(a, elliptical!.id)).sessions[0]).toMatchObject({ speedKmh: 8, avgHeartRate: 132 });

    const watch = await body.listWatchWorkouts(a, 10);
    expect(watch.map((w) => w.performedOn)).toEqual(["2026-12-05", "2026-12-04", "2026-12-02"]);
    // The strength session is a note-only workout (no sets).
    const strength = watch.find((w) => w.performedOn === "2026-12-04")!;
    expect(strength).toMatchObject({ title: "Fuerza (reloj)", exerciseName: null });
    expect(strength.notes).toContain("55 min");
    expect(await countRows(`select count(*) n from strength_sets s join workouts w on w.id = s.workout_id where w.source = 'google_health'`)).toBe(0);

    // Same XP path as app-logged cardio.
    expect((await gamification.getPlayerLevel(a)).xp).toBeGreaterThan(xpBefore);
  });

  it("never double-counts a session logged in the app: it links it instead", async () => {
    const [walk] = await exercises.findExercises(a, "caminata en cinta");
    const sessions = (await workouts.getExerciseHistory(a, walk!.id)).sessions;
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ source: "app", durationMin: 40 });
    expect(await countRows(`select count(*) n from cardio_logs where external_id = '5000000000000001004' and source = 'app'`)).toBe(1);
  });

  it("stores daily metrics, weights (profile follows the latest) and computes recovery", async () => {
    const days = await metrics.getRecentDailyMetrics(a, 7, "2026-12-06");
    expect(days.at(-1)).toEqual({ date: "2026-12-06", steps: 2100, sleepMinutes: 330, restingHr: 63, activeMinutes: 22 });
    expect(days.find((d) => d.date === "2026-12-05")).toMatchObject({ sleepMinutes: 432, steps: 7300 });
    const hint = await metrics.getRecoveryHint(a, "2026-12-06");
    expect(hint).toMatchObject({ status: "lighter", rpeAdjust: -1, sleepMinutes: 330, restingHr: 63 });
    expect(hint?.reasons).toHaveLength(2);

    const overview = await body.getBodyOverview(a);
    expect(overview.weights.map((w) => [w.measuredOn, w.weightKg, w.source])).toEqual([
      ["2026-12-01", 81.5, "google_health"],
      ["2026-12-05", 80.9, "google_health"],
    ]);
    expect((await athlete.getProfile(a)).bodyweightKg).toBe(80.9);
  });

  it("re-sync is idempotent and throttled", async () => {
    const before = {
      workouts: await countRows(`select count(*) n from workouts`),
      cardio: await countRows(`select count(*) n from cardio_logs`),
      weights: await countRows(`select count(*) n from body_weight_logs`),
      metrics: await countRows(`select count(*) n from daily_metrics`),
      achievements: await countRows(`select count(*) n from achievements`),
    };
    // Within the hour: the automatic sync does nothing; within a minute neither does "Sincronizar ahora".
    const calls = google.calls.length;
    expect((await health.syncGoogleHealth(a, "auto", deps("2026-12-06T12:30:00Z"))).status).toBe("throttled");
    expect((await health.syncGoogleHealth(a, "manual", deps("2026-12-06T12:00:30Z"))).status).toBe("throttled");
    expect(google.calls.length).toBe(calls);

    const again = await health.syncGoogleHealth(a, "manual", deps("2026-12-06T12:02:00Z"));
    expect(again.status).toBe("ok");
    expect(again.summary.exercise).toMatchObject({ imported: 0, linked: 0 });
    expect(again.summary.weight).toEqual({ ok: true, imported: 0 });
    // The cursor moved: only the last day is re-read (still a valid, unexpired token: no refresh).
    expect(google.calls.filter((c) => c.key === "exercise").at(-1)!.url.searchParams.get("filter")).toContain('>= "2026-12-05T00:00:00"');
    expect(google.count("token")).toBe(1);
    expect({
      workouts: await countRows(`select count(*) n from workouts`),
      cardio: await countRows(`select count(*) n from cardio_logs`),
      weights: await countRows(`select count(*) n from body_weight_logs`),
      metrics: await countRows(`select count(*) n from daily_metrics`),
      achievements: await countRows(`select count(*) n from achievements`),
    }).toEqual(before);
  });

  it("retries 429 with backoff and refreshes once on 401", async () => {
    google.failOnce("steps", 429, "error-rate-limited");
    google.failOnce("sleep", 401, "error-unauthenticated");
    const tokenCalls = google.count("token");
    const result = await health.syncGoogleHealth(a, "manual", deps("2026-12-06T12:05:00Z"));
    expect(result.status).toBe("ok");
    expect(sleeps.length).toBeGreaterThanOrEqual(1);
    expect(google.count("token")).toBe(tokenCalls + 1);
    google.reset();
  });

  it("a failing data type keeps its cursor while the others advance", async () => {
    const before = (await connection.getHealthConnectionRow(a))!.cursors;
    expect(before.weight).toBe("2026-12-06");
    google.failAlways("weight", 403, "error-permission-denied");
    google.failAlways("sleep", 503, "error-rate-limited");
    const result = await health.syncGoogleHealth(a, "manual", deps("2026-12-07T09:00:00Z"));
    expect(result.status).toBe("partial");
    expect(result.summary.weight).toMatchObject({ ok: false, error: expect.stringContaining("permiso") });
    expect(result.summary.sleep).toMatchObject({ ok: false });
    expect(result.summary.steps).toMatchObject({ ok: true });
    const after = await connection.getHealthConnectionRow(a);
    expect(after!.cursors).toMatchObject({ weight: "2026-12-06", sleep: "2026-12-06", steps: "2026-12-07", exercise: "2026-12-07" });
    expect(after!.lastSyncAt?.toISOString()).toBe("2026-12-07T09:00:00.000Z");
    expect(after!.status).toBe("connected");
    google.reset();
  });

  it("an expired or revoked refresh token asks to reconnect and never crashes", async () => {
    google.refreshFails = true;
    // Access token expired since 2026-12-06 13:05: the first call needs a refresh → invalid_grant.
    const result = await health.syncGoogleHealth(a, "manual", deps("2026-12-09T09:00:00Z"));
    expect(result.status).toBe("reconnect");
    expect((await connection.getHealthConnection(a)).state).toBe("reconnect");
    expect((await connection.getHealthConnectionRow(a))!.cursors.exercise).toBe("2026-12-07");

    const calls = google.calls.length;
    expect((await health.syncGoogleHealth(a, "manual", deps("2026-12-09T10:00:00Z"))).status).toBe("reconnect");
    expect(google.calls.length).toBe(calls);

    // "Reconectar" (OAuth callback again) restores it and keeps the cursors.
    await connection.saveHealthConnection(a, {
      accessToken: "ya29.test-new-access-token",
      refreshToken: null,
      expiresAt: new Date("2026-12-09T11:00:00Z"),
      scope: ALL_SCOPES,
    });
    const view = await connection.getHealthConnection(a);
    expect(view.state).toBe("connected");
    expect((await tokens.getOAuthTokens(a, "google_health"))?.refreshToken).toBe("1//test-refresh-token");
    expect((await connection.getHealthConnectionRow(a))!.cursors.exercise).toBe("2026-12-07");
    google.reset();
  });

  it("types whose scope was not granted are skipped", async () => {
    await connection.saveHealthConnection(a, {
      accessToken: "ya29.test-new-access-token",
      refreshToken: "1//test-refresh-token",
      expiresAt: new Date("2026-12-09T11:00:00Z"),
      scope: ALL_SCOPES.split(" ")[0]!,
    });
    const result = await health.syncGoogleHealth(a, "manual", deps("2026-12-09T10:30:00Z"));
    expect(result.status).toBe("partial");
    expect(result.summary.sleep).toMatchObject({ ok: false });
    expect(result.summary.exercise).toMatchObject({ ok: true });
    expect((await connection.getHealthConnection(a)).missingScopes).toHaveLength(2);
  });

  it("undo never removes watch imports", async () => {
    const imported = await countRows(`select count(*) n from workouts where source = 'google_health'`);
    // Undo only reaches the last MAX_BACKDATE_DAYS days: run it on the sync's own date.
    const deleted = await onDate("2026-12-09", () => workouts.deleteLastWorkout(a));
    expect(deleted?.performedOn).toBe("2026-12-03");
    expect(await countRows(`select count(*) n from workouts where source = 'google_health'`)).toBe(imported);
  });

  it("keeps every user's body and watch data private", async () => {
    const overview = await body.getBodyOverview(b);
    expect(overview.weights).toEqual([]);
    expect(overview.watchWorkouts).toEqual([]);
    expect(overview.recovery).toBeNull();
    expect((await metrics.getRecentDailyMetrics(b, 7, "2026-12-06")).every((d) => d.steps === null && d.restingHr === null)).toBe(true);
    expect((await health.syncGoogleHealth(b, "manual", deps("2026-12-06T12:00:00Z"))).status).toBe("not_connected");
    expect((await connection.getHealthConnection(b)).state).toBe("disconnected");

    await body.logBodyWeight(b, { weightKg: 70.4 });
    expect((await body.getBodyOverview(b)).weights.map((w) => [w.weightKg, w.source])).toEqual([[70.4, "manual"]]);
    expect((await athlete.getAthleteSummary(b)).body.weightTrend?.latestKg).toBe(70.4);
    expect((await body.getBodyOverview(a)).weights.every((w) => w.weightKg !== 70.4)).toBe(true);
    expect((await athlete.getProfile(a)).bodyweightKg).toBe(80.9);
    await expect(body.logBodyWeight(b, { weightKg: 70, measuredOn: "2999-01-01" })).rejects.toThrow(/futuro/);
  });

  it("shows the steps mission only to people with steps data", async () => {
    const { today } = await import("@/server/clock");
    const { isoWeekRange, addDays } = await import("@/domain/dates");
    expect((await gamification.getWeeklyMissions(b)).missions.map((m) => m.id)).not.toContain("steps");
    const { start } = isoWeekRange(today());
    const days = [0, 1, 2, 3].map((i) => addDays(start, i)).filter((d) => d <= today());
    await db.insert(schema.dailyMetrics).values(days.map((date) => ({ userId: b, date, steps: 8000 })));
    const steps = (await gamification.getWeeklyMissions(b)).missions.find((m) => m.id === "steps");
    expect(steps).toMatchObject({ progress: days.length, target: 4 });
  });

  it("Desconectar revokes at Google and deletes the tokens, keeping the imported data", async () => {
    const imported = await countRows(`select count(*) n from workouts where source = 'google_health'`);
    const { revoked } = await connection.disconnectHealth(a, google.fetch as typeof fetch);
    expect(revoked).toBe(true);
    const revoke = google.calls.filter((c) => c.key === "revoke").at(-1)!;
    expect(new URLSearchParams(revoke.body).get("token")).toBe("1//test-refresh-token");
    expect(await tokens.getOAuthTokens(a, "google_health")).toBeNull();
    expect((await connection.getHealthConnection(a)).state).toBe("disconnected");
    expect(await countRows(`select count(*) n from workouts where source = 'google_health'`)).toBe(imported);
    expect((await body.getBodyOverview(a)).weights.length).toBe(2);
  });
});
