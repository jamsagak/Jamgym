/**
 * The /acceso welcome: the signed-in member's latest door / check-in event, asked to TNT
 * (contract: GET members/:id/access-events/latest). The member id always comes from the
 * user's active link, never from the client.
 *
 * Events pass through to the member's own page only: they are never stored, logged, or
 * given to the coach or friends. A fresh granted scan also sends the member's own welcome
 * push (src/server/push/accessWelcome.ts: first name and fixed words, the event id only as
 * the dedupe key). Nothing else from TNT's answer is kept,
 * except that a GRANTED entry records that day's gym visit (the calendar date only, see
 * src/server/attendance), so the attendance count updates right away.
 */
import { accessVisitDate, recordVisit } from "../attendance/service";
import { createRateLimiter } from "../rateLimit";
import type { DevAccessScenario, DevFakeTntGateway } from "./devFakeGateway";
import { getTntGateway } from "./gateway";
import { getActiveLink } from "./links";
import { isTntError, type TntAccessEvent, type TntGateway } from "./port";

export type AccessEvent = TntAccessEvent;

/** What the page receives. `supported: false`: no welcome here (unlinked, TNT off or too old). */
export interface AccessEventBody {
  supported: boolean;
  event: AccessEvent | null;
}

export type AccessEventCheck =
  | { kind: "answer"; body: AccessEventBody }
  /**
   * TNT is down, slow, rate limited or answered something unexpected, or the welcome's
   * share of TNT's rate limit is used up: ask again later (after `retryAfterSeconds`).
   */
  | { kind: "retry"; retryAfterSeconds?: number };

const UNSUPPORTED: AccessEventCheck = { kind: "answer", body: { supported: false, event: null } };

/** Only the contract's fields, whatever the adapter returned. */
const pickEvent = (event: AccessEvent): AccessEvent => ({
  id: event.id,
  occurredAt: event.occurredAt,
  outcome: event.outcome,
  reason: event.outcome === "denied" ? event.reason : null,
  gymName: event.gymName,
});

const DEV_SCENARIOS: Readonly<Record<string, DevAccessScenario>> = {
  denegado: "denied",
  denied: "denied",
  "sin-foto": "photo_required",
  "foto-vencida": "photo_expired",
  "sin-contrato": "contract_required",
};

/**
 * The development demo scenario from `?demo=`: `denegado`, `sin-foto`, `foto-vencida` or
 * `sin-contrato` (each a denial with TNT's copy); anything else: none.
 */
export function parseDevAccessScenario(value: string | null | undefined): DevAccessScenario | undefined {
  return value && Object.hasOwn(DEV_SCENARIOS, value) ? DEV_SCENARIOS[value] : undefined;
}

/**
 * One TNT answer per member is shared for this long after it arrives (and while it is in
 * flight), however many requests ask: every Jamgym call shares TNT's single rate limit,
 * so a loop or several open /acceso tabs must not use it up for everyone else.
 */
export const ACCESS_EVENT_REUSE_MS = 3_000;

/**
 * Most TNT calls the welcome may make per minute, for all members together. TNT has one
 * rate limit per secret (600/min by default) for every Jamgym call; the welcome is the
 * only nice-to-have among them, so it never takes more than this share and the QR,
 * the membership gate, sign-in codes and linking always keep the rest.
 */
export const ACCESS_EVENT_TNT_CALLS_PER_MINUTE = 240;
/** How long pages wait before polling again once that share is used up. */
export const ACCESS_EVENT_BUDGET_RETRY_SECONDS = 10;

/** One window for the whole server process (one Node instance). Never logged or persisted. */
const tntBudget = createRateLimiter({ limit: ACCESS_EVENT_TNT_CALLS_PER_MINUTE, windowMs: 60_000 });
export const resetAccessEventBudget = () => tntBudget.reset();
const BUDGET_SPENT: AccessEventCheck = { kind: "retry", retryAfterSeconds: ACCESS_EVENT_BUDGET_RETRY_SECONDS };

interface SharedCheck {
  promise: Promise<AccessEventCheck>;
  /** null while TNT is still answering. */
  settledAt: number | null;
}

/** Per gateway instance (a new adapter, e.g. a config change or a test, starts empty). Never logged or persisted. */
const sharedChecks = new WeakMap<TntGateway, Map<string, SharedCheck>>();

function shared(gateway: TntGateway, key: string, load: () => Promise<AccessEventCheck>): Promise<AccessEventCheck> {
  let checks = sharedChecks.get(gateway);
  if (!checks) {
    checks = new Map();
    sharedChecks.set(gateway, checks);
  }
  const now = Date.now();
  const fresh = (check: SharedCheck) => check.settledAt === null || now - check.settledAt < ACCESS_EVENT_REUSE_MS;
  const hit = checks.get(key);
  if (hit && fresh(hit)) return hit.promise;
  for (const [k, check] of checks) if (!fresh(check)) checks.delete(k);
  // Only real TNT calls count against the shared budget; a refusal is not cached.
  if (!tntBudget.hit("tnt", now)) return Promise.resolve(BUDGET_SPENT);
  const check: SharedCheck = { promise: load(), settledAt: null };
  checks.set(key, check);
  void check.promise.finally(() => {
    check.settledAt = Date.now();
  });
  return check.promise;
}

/** A granted entry is a gym visit: store its date (only the date). A failure never affects the welcome. */
async function recordGrantedVisit(userId: string, event: AccessEvent): Promise<void> {
  if (event.outcome !== "granted") return;
  const date = accessVisitDate(event.occurredAt);
  if (!date) return;
  await recordVisit(userId, date).catch(() => {
    console.warn("[attendance] could not record a visit");
  });
}

async function askTnt(gateway: TntGateway, userId: string, tntMemberId: string, devScenario: DevAccessScenario | undefined): Promise<AccessEventCheck> {
  try {
    // The demo scenario only ever reaches the development fake (it refuses to run in production).
    const result =
      gateway.kind === "dev-fake" && devScenario
        ? await (gateway as DevFakeTntGateway).latestAccessEvent(tntMemberId, devScenario)
        : await gateway.latestAccessEvent(tntMemberId);
    if (!result.supported) return UNSUPPORTED;
    const event = result.event ? pickEvent(result.event) : null;
    if (event) await recordGrantedVisit(userId, event);
    return { kind: "answer", body: { supported: true, event } };
  } catch (error) {
    // TNT no longer knows the member (the QR screen says so) or the integration is off.
    if (isTntError(error, "not_found") || isTntError(error, "disabled") || isTntError(error, "unsupported")) return UNSUPPORTED;
    return { kind: "retry" };
  }
}

export async function getLatestAccessEvent(userId: string, options: { devScenario?: DevAccessScenario } = {}): Promise<AccessEventCheck> {
  const gateway = getTntGateway();
  if (gateway.kind === "disabled") return UNSUPPORTED;
  // A database hiccup reading the link: the page polls again instead of giving up.
  const link = await getActiveLink(userId).catch(() => "error" as const);
  if (link === "error") return { kind: "retry" };
  if (!link) return UNSUPPORTED;
  const { tntMemberId } = link;
  const devScenario = gateway.kind === "dev-fake" ? options.devScenario : undefined;
  return shared(gateway, `${tntMemberId}|${devScenario ?? ""}`, () => askTnt(gateway, userId, tntMemberId, devScenario));
}
