/**
 * Coach usage tracking against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped): routing signals from the latest attempts and the admins' cost report.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_TABLES, createTestUser } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_URL)("coach usage events (real database)", () => {
  let closeDb: () => Promise<void>;
  let usage: typeof import("@/server/coach/usageEvents");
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
    await db.execute(sql.raw(`truncate table ${ALL_TABLES} restart identity cascade`));
    a = await createTestUser("member.a@example.com");
    b = await createTestUser("member.b@example.com");
    usage = await import("@/server/coach/usageEvents");
  });

  afterAll(async () => {
    await closeDb?.();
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

    const member = { id: b, name: null, email: "member.b@example.com", image: null, username: "memberb", isOwner: false, isAdmin: false, coachDisabled: false };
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
});
