/**
 * Google Health API integration constants (https://developers.google.com/health).
 * Same OAuth client as Google sign-in (AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET); the health
 * scopes are requested separately (incremental authorization) and the tokens are kept
 * encrypted in oauth_tokens under HEALTH_PROVIDER.
 */
import type { HealthDataType } from "@/domain/health";

export const HEALTH_PROVIDER = "google_health";

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const HEALTH_API_BASE = "https://health.googleapis.com/v4";

/** Read-only scopes, one per data family we read (https://developers.google.com/health/scopes). */
export const HEALTH_SCOPES = {
  /** exercise, steps, active-minutes */
  activity: "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
  /** daily-resting-heart-rate, weight */
  metrics: "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
  /** sleep */
  sleep: "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
} as const;

export const REQUESTED_SCOPES = [HEALTH_SCOPES.activity, HEALTH_SCOPES.metrics, HEALTH_SCOPES.sleep];

/** Scope each synced data type needs (types whose scope the user unticked are skipped). */
export const SCOPE_FOR_TYPE: Record<HealthDataType, string> = {
  exercise: HEALTH_SCOPES.activity,
  steps: HEALTH_SCOPES.activity,
  activeMinutes: HEALTH_SCOPES.activity,
  restingHr: HEALTH_SCOPES.metrics,
  weight: HEALTH_SCOPES.metrics,
  sleep: HEALTH_SCOPES.sleep,
};

export const CALLBACK_PATH = "/api/health/callback";
export const STATE_COOKIE = "jamgym_health_oauth";
/** The consent round-trip must finish within this time. */
export const STATE_TTL_SECONDS = 10 * 60;

/** First sync reads this many days back. */
export const FIRST_SYNC_DAYS = 30;
/** Automatic sync (when the app is opened) runs at most once per hour. */
export const AUTO_SYNC_INTERVAL_MS = 60 * 60 * 1000;
/** "Sincronizar ahora" can't overlap or be hammered. */
export const MANUAL_SYNC_INTERVAL_MS = 60 * 1000;

type Env = Record<string, string | undefined>;

/** Available when the Google OAuth client is configured. */
export function isHealthAvailable(env: Env = process.env): boolean {
  return Boolean(env.AUTH_GOOGLE_ID?.trim() && env.AUTH_GOOGLE_SECRET?.trim());
}

/**
 * Google Health sync is turned off by the gym (it is not needed): no Perfil row, no
 * automatic sync, and the connect / callback / sync routes answer 404. The code and the
 * tables stay; GOOGLE_HEALTH_ENABLED=true (with the Google OAuth client) turns it back on.
 */
export function isHealthEnabled(env: Env = process.env): boolean {
  return env.GOOGLE_HEALTH_ENABLED?.trim().toLowerCase() === "true" && isHealthAvailable(env);
}

/** Response of the health routes while the feature is turned off. */
export const HEALTH_DISABLED_STATUS = 404;

export function googleClient(env: Env = process.env): { clientId: string; clientSecret: string } {
  const clientId = env.AUTH_GOOGLE_ID?.trim();
  const clientSecret = env.AUTH_GOOGLE_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error("AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET are not configured");
  return { clientId, clientSecret };
}

/**
 * Public origin of the app: APP_URL, else AUTH_URL, else the request's origin (behind
 * Easypanel's proxy: X-Forwarded-Host / X-Forwarded-Proto). The redirect URI must match
 * one registered in Google Cloud exactly.
 */
export function appOrigin(request: { url: string; headers: Headers }, env: Env = process.env): string {
  for (const value of [env.APP_URL, env.AUTH_URL]) {
    if (value?.trim()) {
      try {
        return new URL(value.trim()).origin;
      } catch {
        // ignore malformed values and fall back to the request
      }
    }
  }
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return host ? `${proto || url.protocol.replace(":", "")}://${host}` : url.origin;
}

export function redirectUri(origin: string): string {
  return `${origin}${CALLBACK_PATH}`;
}
