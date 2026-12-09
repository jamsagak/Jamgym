/**
 * Coach usage and cost tracking (coach_usage_events): one row per Claude attempt of a
 * turn, the routing signals derived from the latest rows, and the admins' cost report.
 */
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { coachUsageEvents, users, type CoachAttemptOutcome } from "@/db/schema";
import { estimateMonthlyCostPerMember, percentOf, PRICES_SOURCE_DATE, roundUsd } from "@/domain/coachPricing";
import type { CoachTier } from "@/domain/coachRouting";
import { isAdminEmail } from "@/lib/auth";
import { UserFacingError } from "../errors";
import type { AppUser } from "../users/service";

export interface NewCoachUsageEvent {
  userId: string;
  model: string;
  tier: CoachTier;
  routeReason: string;
  escalated: boolean;
  outcome: CoachAttemptOutcome;
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  iterations: number;
  estimatedCostUsd: number;
  createdAt?: Date;
}

export async function recordCoachUsage(event: NewCoachUsageEvent): Promise<void> {
  await getDb()
    .insert(coachUsageEvents)
    .values({ ...event, createdAt: event.createdAt ?? new Date() });
}

/** Outcomes that count as a failed turn for routing (rate limits / auth are not the model's fault). */
const FAILED_OUTCOMES: ReadonlySet<CoachAttemptOutcome> = new Set([
  "empty",
  "refusal",
  "max_iterations",
  "truncated",
  "error",
]);
/** Only turns this recent shape the routing of the next one (same conversation). */
export const ROUTING_MEMORY_MS = 30 * 60 * 1000;

export interface CoachRoutingSignals {
  recentFailures: number;
  previousTier: CoachTier | null;
  /** Route reason of that latest attempt ("escalation_*" for a retry). */
  previousReason: string | null;
}

/**
 * Routing inputs from the user's latest attempts (last 30 minutes): how many turns in a
 * row ended in failure, and which tier answered the last one and why.
 */
export async function getCoachRoutingSignals(userId: string, now: Date = new Date()): Promise<CoachRoutingSignals> {
  const rows = await getDb()
    .select({ tier: coachUsageEvents.tier, outcome: coachUsageEvents.outcome, routeReason: coachUsageEvents.routeReason })
    .from(coachUsageEvents)
    .where(and(eq(coachUsageEvents.userId, userId), gte(coachUsageEvents.createdAt, new Date(now.getTime() - ROUTING_MEMORY_MS))))
    .orderBy(desc(coachUsageEvents.createdAt))
    .limit(5);
  let recentFailures = 0;
  for (const row of rows) {
    if (!FAILED_OUTCOMES.has(row.outcome)) break;
    recentFailures += 1;
  }
  return { recentFailures, previousTier: rows[0]?.tier ?? null, previousReason: rows[0]?.routeReason ?? null };
}

// ---------------------------------------------------------------------------
// Cost report (admins)
// ---------------------------------------------------------------------------

export interface CoachCostReport {
  days: number;
  pricesAsOf: string;
  totalUsd: number;
  /** Coach messages answered (attempts that were not an escalation retry). */
  turns: number;
  /** Turns retried on the smart model after the fast one failed. */
  escalations: number;
  /** Share of turns answered by each tier (an escalated turn counts as smart). */
  fastPct: number;
  smartPct: number;
  avgPerTurnUsd: number;
  /** Non-admin members who used the coach in the period (all users when no member did). */
  activeMembers: number;
  membersExcludeAdmins: boolean;
  monthlyPerMemberUsd: number;
  byModel: { model: string; attempts: number; costUsd: number }[];
  perUser: { userId: string; name: string | null; email: string | null; isAdmin: boolean; turns: number; costUsd: number }[];
}

export async function getCoachCostReport(actor: AppUser, now: Date = new Date(), days = 30): Promise<CoachCostReport> {
  if (!actor.isAdmin) throw new UserFacingError("Solo un administrador puede ver el coste del coach.");
  const db = getDb();
  const e = coachUsageEvents;
  const since = new Date(now.getTime() - days * 24 * 3600 * 1000);
  const cost = sql<number>`coalesce(sum(${e.estimatedCostUsd}), 0)`.mapWith(Number);
  const turns = sql<number>`count(*) filter (where not ${e.escalated})`.mapWith(Number);

  const [tiers, byModel, perUserRows] = await Promise.all([
    db
      .select({ tier: e.tier, escalated: e.escalated, attempts: sql<number>`count(*)`.mapWith(Number) })
      .from(e)
      .where(gte(e.createdAt, since))
      .groupBy(e.tier, e.escalated),
    db
      .select({ model: e.model, attempts: sql<number>`count(*)`.mapWith(Number), costUsd: cost })
      .from(e)
      .where(gte(e.createdAt, since))
      .groupBy(e.model)
      .orderBy(desc(cost)),
    db
      .select({ userId: e.userId, name: users.name, email: users.email, isOwner: users.isOwner, turns, costUsd: cost })
      .from(e)
      .innerJoin(users, eq(users.id, e.userId))
      .where(gte(e.createdAt, since))
      .groupBy(e.userId, users.name, users.email, users.isOwner)
      .orderBy(desc(cost)),
  ]);

  const count = (tier: CoachTier, escalated: boolean) =>
    tiers.filter((t) => t.tier === tier && t.escalated === escalated).reduce((n, t) => n + t.attempts, 0);
  const escalations = count("smart", true) + count("fast", true);
  const totalTurns = count("fast", false) + count("smart", false);
  const smartTurns = count("smart", false) + escalations;

  const perUser = perUserRows.map(({ isOwner, ...row }) => ({
    ...row,
    costUsd: roundUsd(row.costUsd),
    isAdmin: isOwner || isAdminEmail(row.email),
  }));
  const totalUsd = roundUsd(perUser.reduce((sum, u) => sum + u.costUsd, 0));
  const members = perUser.filter((u) => !u.isAdmin && u.turns > 0);
  const membersExcludeAdmins = members.length > 0;
  const counted = membersExcludeAdmins ? members : perUser.filter((u) => u.turns > 0);
  const countedUsd = counted.reduce((sum, u) => sum + u.costUsd, 0);

  return {
    days,
    pricesAsOf: PRICES_SOURCE_DATE,
    totalUsd,
    turns: totalTurns,
    escalations,
    fastPct: percentOf(totalTurns - smartTurns, totalTurns),
    smartPct: percentOf(smartTurns, totalTurns),
    avgPerTurnUsd: totalTurns > 0 ? roundUsd(totalUsd / totalTurns) : 0,
    activeMembers: counted.length,
    membersExcludeAdmins,
    monthlyPerMemberUsd: estimateMonthlyCostPerMember(countedUsd, counted.length, days),
    byModel: byModel.map((m) => ({ ...m, costUsd: roundUsd(m.costUsd) })),
    perUser,
  };
}
