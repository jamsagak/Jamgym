/**
 * Coach quota rules (pure, no I/O): the daily message limit, the per-user daily and
 * monthly spend caps (USD, from coach_usage_events) and the one-turn-at-a-time guard.
 * The server reads the inputs under a per-user lock (server/coach/usage.ts), so parallel
 * requests cannot slip past these limits.
 */

export interface CoachCaps {
  /** Coach messages per day for members (COACH_DAILY_LIMIT). */
  dailyMessages: number;
  /** Estimated spend per user and day in USD; null = no cap (COACH_DAILY_USD_CAP). */
  dailyUsd: number | null;
  /** Estimated spend per user and calendar month in USD; null = no cap (COACH_MONTHLY_USD_CAP). */
  monthlyUsd: number | null;
  /** Admins are unlimited unless this is set (COACH_CAPS_INCLUDE_ADMINS): then the USD caps apply to them too. */
  includeAdmins: boolean;
}

export interface CoachQuotaUsage {
  /** Messages the user sent to the coach today (app time zone). */
  messagesToday: number;
  /** Estimated spend today and this calendar month (app time zone). */
  spentTodayUsd: number;
  spentMonthUsd: number;
  /** A previous turn of this user is still running. */
  turnInFlight: boolean;
}

/**
 * Hard deadline of one coach turn (every attempt and tool call together): the turn is
 * aborted when it passes, so it can never outlive the one-turn-at-a-time guard below.
 * A self-hosted Node server does not enforce the route's `maxDuration`.
 */
export const COACH_TURN_DEADLINE_MS = 110_000;
/**
 * A turn whose user message has no reply yet counts as running for this long: longer than
 * the deadline (plus time to record its usage), so a running turn always blocks the next one.
 * A turn that died without replying frees itself after it.
 */
export const TURN_IN_FLIGHT_MS = COACH_TURN_DEADLINE_MS + 20_000;

export type CoachQuotaRefusal = "busy" | "limit" | "daily_cost" | "monthly_cost";

export type CoachQuotaDecision = { allowed: true; remaining: number | null } | { allowed: false; reason: CoachQuotaRefusal };

/**
 * Whether one more coach turn fits. Admins are unlimited unless `caps.includeAdmins`
 * (then the USD caps and the one-turn guard apply to them, never the message limit).
 * Capped users wait for their previous turn to finish, which bounds how far a burst of
 * parallel requests can overshoot a spend cap (to one turn): the spend of a running turn
 * is only recorded when it ends.
 */
export function evaluateCoachQuota(isAdmin: boolean, usage: CoachQuotaUsage, caps: CoachCaps): CoachQuotaDecision {
  const capped = !isAdmin || caps.includeAdmins;
  if (capped && caps.monthlyUsd !== null && usage.spentMonthUsd >= caps.monthlyUsd) return { allowed: false, reason: "monthly_cost" };
  if (capped && caps.dailyUsd !== null && usage.spentTodayUsd >= caps.dailyUsd) return { allowed: false, reason: "daily_cost" };
  if (!isAdmin && usage.messagesToday >= caps.dailyMessages) return { allowed: false, reason: "limit" };
  if (capped && usage.turnInFlight) return { allowed: false, reason: "busy" };
  return isAdmin ? { allowed: true, remaining: null } : { allowed: true, remaining: caps.dailyMessages - usage.messagesToday };
}

/**
 * The chat's quota line (BHC-13): messages left today out of the daily limit. Members only:
 * admins are unlimited (no line). Spend caps are never shown (amounts stay private).
 */
export function coachQuotaLabel(remaining: number, limit: number): string {
  if (remaining <= 0) return `Ya usaste tus ${limit} mensajes de hoy. Mañana tienes ${limit} más.`;
  if (remaining === 1) return "Te queda 1 mensaje hoy.";
  return `Te quedan ${remaining} de ${limit} mensajes hoy.`;
}

/** Friendly Spanish message for each refusal (never shows amounts or configuration). */
export function coachQuotaMessage(reason: CoachQuotaRefusal, caps: CoachCaps, coachName: string): string {
  switch (reason) {
    case "busy":
      return "Todavía estoy respondiendo tu mensaje anterior. Espera unos segundos y vuelve a intentarlo.";
    case "limit":
      return `Llegaste al límite de ${caps.dailyMessages} mensajes diarios con ${coachName}. Mañana podrás seguir conversando; mientras tanto, la app sigue funcionando con normalidad.`;
    case "daily_cost":
      return `Por hoy ya usaste tu cupo de ${coachName}. Mañana podrás seguir conversando; mientras tanto, la app sigue funcionando con normalidad.`;
    case "monthly_cost":
      return `Este mes ya usaste tu cupo de ${coachName}. El próximo mes podrás seguir conversando; mientras tanto, la app sigue funcionando con normalidad.`;
  }
}
