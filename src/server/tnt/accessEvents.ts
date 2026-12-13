/**
 * The /acceso welcome: the signed-in member's latest door / check-in event, asked to TNT
 * (contract: GET members/:id/access-events/latest). The member id always comes from the
 * user's active link, never from the client.
 *
 * Events pass through to the member's own page only: they are never stored, logged, or
 * given to the coach, friends or notifications. Nothing else from TNT's answer is kept.
 */
import type { DevAccessScenario, DevFakeTntGateway } from "./devFakeGateway";
import { getTntGateway } from "./gateway";
import { getActiveLink } from "./links";
import { isTntError, type TntAccessEvent } from "./port";

export type AccessEvent = TntAccessEvent;

/** What the page receives. `supported: false`: no welcome here (unlinked, TNT off or too old). */
export interface AccessEventBody {
  supported: boolean;
  event: AccessEvent | null;
}

export type AccessEventCheck =
  | { kind: "answer"; body: AccessEventBody }
  /** TNT is down, slow, rate limited or answered something unexpected: ask again later. */
  | { kind: "retry" };

const UNSUPPORTED: AccessEventCheck = { kind: "answer", body: { supported: false, event: null } };

/** Only the contract's fields, whatever the adapter returned. */
const pickEvent = (event: AccessEvent): AccessEvent => ({
  id: event.id,
  occurredAt: event.occurredAt,
  outcome: event.outcome,
  reason: event.outcome === "denied" ? event.reason : null,
  gymName: event.gymName,
});

/** The development demo scenario from `?demo=` (`denegado` / `denied`); anything else: none. */
export function parseDevAccessScenario(value: string | null | undefined): DevAccessScenario | undefined {
  return value === "denegado" || value === "denied" ? "denied" : undefined;
}

export async function getLatestAccessEvent(userId: string, options: { devScenario?: DevAccessScenario } = {}): Promise<AccessEventCheck> {
  const gateway = getTntGateway();
  if (gateway.kind === "disabled") return UNSUPPORTED;
  const link = await getActiveLink(userId);
  if (!link) return UNSUPPORTED;
  try {
    // The demo scenario only ever reaches the development fake (it refuses to run in production).
    const result =
      gateway.kind === "dev-fake" && options.devScenario
        ? await (gateway as DevFakeTntGateway).latestAccessEvent(link.tntMemberId, options.devScenario)
        : await gateway.latestAccessEvent(link.tntMemberId);
    if (!result.supported) return UNSUPPORTED;
    return { kind: "answer", body: { supported: true, event: result.event ? pickEvent(result.event) : null } };
  } catch (error) {
    // TNT no longer knows the member (the QR screen says so) or the integration is off.
    if (isTntError(error, "not_found") || isTntError(error, "disabled") || isTntError(error, "unsupported")) return UNSUPPORTED;
    return { kind: "retry" };
  }
}
