/**
 * The TntGateway the app uses, chosen from the environment (src/server/tnt/config.ts):
 * HTTP when TNT_API_URL + JAMGYM_INTEGRATION_SECRET are set, the development-only fake
 * when explicitly enabled, otherwise a gateway whose every call is `disabled`.
 * One instance per process (it holds the circuit breaker).
 */
import { assertServerSide, isDevFakeTntEnabled, tntHttpConfig } from "./config";
import { DevFakeTntGateway } from "./devFakeGateway";
import { HttpTntGateway } from "./httpGateway";
import { DisabledTntGateway, type TntGateway } from "./port";

assertServerSide();

/**
 * Bumped whenever the TntGateway port gains a method, so a development server's hot
 * reload replaces the shared instance instead of keeping one without the new method.
 */
const PORT_VERSION = 3;

const store = globalThis as unknown as { __jamgymTnt?: { key: string; gateway: TntGateway }; __jamgymTntOverride?: TntGateway | null };

export function getTntGateway(): TntGateway {
  if (store.__jamgymTntOverride) return store.__jamgymTntOverride;
  const http = tntHttpConfig();
  const mode = http ? `http:${http.baseUrl}` : isDevFakeTntEnabled() ? "dev-fake" : "disabled";
  const key = `v${PORT_VERSION}:${mode}`;
  if (store.__jamgymTnt?.key !== key) {
    const gateway = http ? new HttpTntGateway(http) : mode === "dev-fake" ? new DevFakeTntGateway() : new DisabledTntGateway();
    store.__jamgymTnt = { key, gateway };
  }
  return store.__jamgymTnt.gateway;
}

/** Tests: replace the gateway (null restores the environment's). */
export function setTntGatewayForTests(gateway: TntGateway | null): void {
  store.__jamgymTntOverride = gateway;
  store.__jamgymTnt = undefined;
}

/** Whether TNT features should be offered (configured, the dev fake, or a test gateway). */
export function tntAvailable(): boolean {
  return getTntGateway().kind !== "disabled";
}
