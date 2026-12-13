/**
 * Coach usage tracking against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped): routing signals from the latest attempts, the admins' cost report and
 * the atomic quota reservation (daily messages, spend caps, one turn at a time).
 */
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestUser, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_URL)("coach usage events (real database)", () => {
  let closeDb: () => Promise<void>;
  let usage: typeof import("@/server/coach/usageEvents");
  let quota: typeof import("@/server/coach/usage");
  let chat: typeof import("@/server/coach/chatRepository");
  let a = "";
  let b = "";
  const NOW = new Date("2026-12-09T12:00:00Z");
  const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
  const event = (userId: string, over: Partial<import("@/server/coach/usageEvents").NewCoachUsageEvent>) => ({
    userId,
    model: "claude-haiku-5-5",
    tier: "fast" as const,
    routeReason: "routine",
    escalated: false,
    outcome: "ok" as const,
    inputTokens: 1000,
    outputTokens: 100,
    cacheReadInputTokens: 9000,
    cacheCreationInputTokens: 0,
    iterations: 1,
    estimatedCostUsd: 0.001,
    ...over,
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    const db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    a = await createTestUser("member.a@example.com");
    b = await createTestUser("member.b@example.com");
    usage = await import("@/server/coach/usageEvents");
    quota = await import("@/server/coach/usage");
    chat = await import("@/server/coach/chatRepository");
  });

  afterAll(async () => {
    await closeDb?.();
  });

  afterEach(() => vi.unstubAllEnvs());

  const member = (id: string, email: string) => ({
    id,
    name: null,
    email,
    image: null,
    username: email.split("@")[0]!,
    isOwner: false,
    isAdmin: false,
    coachAccess: "granted" as const,
  });

  it("derives the routing signals from the latest attempts of the last 30 minutes", async () => {
    const none = { recentFailures: 0, previousTier: null, previousReason: null };
    expect(await usage.getCoachRoutingSignals(a, NOW)).toEqual(none);

    await usage.recordCoachUsage(event(a, { createdAt: minutesAgo(90), outcome: "error" }));
    expect(await usage.getCoachRoutingSignals(a, NOW)).toEqual(none);

    await usage.recordCoachUsage(event(a, { createdAt: minutesAgo(10), outcome: "empty" }));
    await usage.recordCoachUsage(
      event(a, { createdAt: minutesAgo(9), outcome: "truncated", tier: "smart", model: "claude-sonnet-5-5", escalated: true, routeReason: "escalation_empty" }),
    );
    expect(await usage.getCoachRoutingSignals(a, NOW)).toEqual({ recentFailures: 2, previousTier: "smart", previousReason: "escalation_empty" });

    await usage.recordCoachUsage(event(a, { createdAt: minutesAgo(5), tier: "smart", model: "claude-sonnet-5-5", routeReason: "previous_failure" }));
    expect(await usage.getCoachRoutingSignals(a, NOW)).toEqual({ recentFailures: 0, previousTier: "smart", previousReason: "previous_failure" });
    // Other users never see A's signals.
    expect(await usage.getCoachRoutingSignals(b, NOW)).toEqual(none);
  });

  it("reports cost per person, per model and per tier to admins only", async () => {
    await usage.recordCoachUsage(event(b, { createdAt: minutesAgo(60), estimatedCostUsd: 0.002 }));
    await usage.recordCoachUsage(event(b, { createdAt: minutesAgo(30), estimatedCostUsd: 0.003 }));
    // Older than the 30-day window: ignored.
    await usage.recordCoachUsage(event(b, { createdAt: new Date(NOW.getTime() - 40 * 24 * 3600 * 1000), estimatedCostUsd: 5 }));

    const member = { id: b, name: null, email: "member.b@example.com", image: null, username: "memberb", isOwner: false, isAdmin: false, coachAccess: "granted" as const };
    await expect(usage.getCoachCostReport(member, NOW)).rejects.toThrow(/administrador/);

    const report = await usage.getCoachCostReport({ ...member, isAdmin: true }, NOW);
    // A: error, empty (escalated: + 1 retry row) and previous_failure = 3 turns; B: 2 turns.
    expect(report.turns).toBe(5);
    expect(report.escalations).toBe(1);
    // Answered by smart: A's escalated turn and A's previous_failure turn = 2 of 5.
    expect(report.smartPct).toBe(40);
    expect(report.fastPct).toBe(60);
    expect(report.totalUsd).toBeCloseTo(0.001 * 4 + 0.005, 6);
    expect(report.perUser.map((u) => [u.email, u.turns])).toEqual([
      ["member.b@example.com", 2],
      ["member.a@example.com", 3],
    ]);
    expect(report.byModel.map((m) => m.model).sort()).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5"]);
    expect(report.activeMembers).toBe(2);
    expect(report.monthlyPerMemberUsd).toBeCloseTo((0.004 + 0.005) / 2, 6);
  });

  it("reserves one turn at a time per user, even for parallel requests", async () => {
    vi.stubEnv("APP_TIMEZONE", "America/Lima");
    const c = member(await createTestUser("member.c@example.com"), "member.c@example.com");
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => quota.reserveCoachTurn(c, `mensaje ${i}`)));
    expect(results.filter((r) => r.allowed)).toHaveLength(1);
    expect(results.filter((r) => !r.allowed).map((r) => !r.allowed && r.reason)).toEqual(Array(7).fill("busy"));
    // Only the reserved message was saved.
    expect((await chat.getRecentChatMessages(c.id, 50)).map((m) => m.role)).toEqual(["user"]);
    // Once the turn has its reply, the next message gets through.
    await chat.saveChatMessage(c.id, "assistant", "respuesta");
    expect(await quota.reserveCoachTurn(c, "otra")).toMatchObject({ allowed: true });
    // A turn that died without a reply stops holding the next one after a while.
    const later = new Date(Date.now() + quota.TURN_IN_FLIGHT_MS + 1000);
    expect(await quota.reserveCoachTurn(c, "y otra", later)).toMatchObject({ allowed: true });
  });

  it("parallel requests never exceed the daily message limit", async () => {
    vi.stubEnv("APP_TIMEZONE", "America/Lima");
    vi.stubEnv("COACH_DAILY_LIMIT", "3");
    const d = member(await createTestUser("member.d@example.com"), "member.d@example.com");
    // Each turn finishes (reply saved) before the next attempt, so only the limit can refuse.
    let allowed = 0;
    for (let round = 0; round < 3; round += 1) {
      const results = await Promise.all(Array.from({ length: 4 }, () => quota.reserveCoachTurn(d, "hola")));
      allowed += results.filter((r) => r.allowed).length;
      await chat.saveChatMessage(d.id, "assistant", "ok");
    }
    expect(allowed).toBe(3);
    const refused = await quota.reserveCoachTurn(d, "una más");
    expect(refused).toMatchObject({ allowed: false, reason: "limit" });
    expect(!refused.allowed && refused.message).toContain("3 mensajes");
  });

  it("refuses members past the daily or the monthly spend cap; admins stay unlimited", async () => {
    vi.stubEnv("APP_TIMEZONE", "America/Lima");
    vi.stubEnv("COACH_DAILY_USD_CAP", "0.10");
    vi.stubEnv("COACH_MONTHLY_USD_CAP", "1");
    const now = new Date("2026-12-20T17:00:00Z"); // 12:00 in Lima
    const e = member(await createTestUser("member.e@example.com"), "member.e@example.com");
    expect(await quota.checkCoachAccess(e, now)).toMatchObject({ allowed: true });

    // Yesterday's spend (Lima time) does not count for today, only for the month.
    await usage.recordCoachUsage(event(e.id, { createdAt: new Date("2026-12-20T04:00:00Z"), estimatedCostUsd: 0.5 }));
    expect(await quota.checkCoachAccess(e, now)).toMatchObject({ allowed: true });
    await usage.recordCoachUsage(event(e.id, { createdAt: new Date("2026-12-20T15:00:00Z"), estimatedCostUsd: 0.06 }));
    await usage.recordCoachUsage(event(e.id, { createdAt: new Date("2026-12-20T16:00:00Z"), estimatedCostUsd: 0.05 }));
    const daily = await quota.reserveCoachTurn(e, "hola", now);
    expect(daily).toMatchObject({ allowed: false, reason: "daily_cost" });
    expect(!daily.allowed && daily.message).not.toMatch(/USD|\$|COACH_/);

    // Tomorrow the daily cap starts again; last month's spend never counts.
    const tomorrow = new Date("2026-12-21T17:00:00Z");
    await usage.recordCoachUsage(event(e.id, { createdAt: new Date("2026-11-30T12:00:00Z"), estimatedCostUsd: 3 }));
    expect(await quota.checkCoachAccess(e, tomorrow)).toMatchObject({ allowed: true });
    await usage.recordCoachUsage(event(e.id, { createdAt: new Date("2026-12-15T12:00:00Z"), estimatedCostUsd: 0.4 }));
    expect(await quota.checkCoachAccess(e, tomorrow)).toMatchObject({ allowed: false, reason: "monthly_cost" });
    // January is a new month.
    expect(await quota.checkCoachAccess(e, new Date("2027-01-02T17:00:00Z"))).toMatchObject({ allowed: true });

    // Admins are unlimited unless the caps include them.
    const admin = { ...e, isAdmin: true };
    expect(await quota.checkCoachAccess(admin, tomorrow)).toEqual({ allowed: true, remaining: null });
    vi.stubEnv("COACH_CAPS_INCLUDE_ADMINS", "true");
    expect(await quota.checkCoachAccess(admin, tomorrow)).toMatchObject({ allowed: false, reason: "monthly_cost" });
  });
});
