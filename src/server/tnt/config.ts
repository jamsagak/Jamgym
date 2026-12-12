/**
 * TNT integration settings (server-only). The integration is ON when both TNT_API_URL
 * and JAMGYM_INTEGRATION_SECRET are set; otherwise every TNT feature says it is not
 * available and the rest of the app keeps working.
 *
 * Local development can opt into an in-memory fake (TNT_DEV_FAKE=true) ONLY when
 * NODE_ENV is "development" and TNT_API_URL is unset: it can never run in production.
 */
type Env = Record<string, string | undefined>;

const filled = (value: string | undefined): boolean => Boolean(value?.trim());

/** Throws when imported into a browser bundle by mistake (the secret must never reach the client). */
export function assertServerSide(): void {
  if (typeof window !== "undefined") throw new Error("The TNT gateway is server-only");
}

export function tntHttpConfig(env: Env = process.env): { baseUrl: string; secret: string } | null {
  if (!filled(env.TNT_API_URL) || !filled(env.JAMGYM_INTEGRATION_SECRET)) return null;
  return { baseUrl: env.TNT_API_URL!.trim(), secret: env.JAMGYM_INTEGRATION_SECRET!.trim() };
}

/** Development-only fake TNT (see src/server/tnt/devFakeGateway.ts). Never in production. */
export function isDevFakeTntEnabled(env: Env = process.env): boolean {
  return env.NODE_ENV === "development" && !filled(env.TNT_API_URL) && env.TNT_DEV_FAKE === "true";
}

export function isTntEnabled(env: Env = process.env): boolean {
  return tntHttpConfig(env) !== null || isDevFakeTntEnabled(env);
}
