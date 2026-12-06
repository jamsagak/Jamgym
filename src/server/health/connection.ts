/**
 * Google Health connection per user: tokens (encrypted, oauth_tokens) plus the sync state
 * (health_connections). Only the session user's id is ever used as the key.
 */
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { healthConnections, type HealthConnectionRow } from "@/db/schema";
import { deleteOAuthTokens, getOAuthTokens, saveOAuthTokens } from "../users/oauthTokens";
import { HEALTH_PROVIDER, REQUESTED_SCOPES, isHealthAvailable } from "./config";
import { revokeToken, type FetchFn, type TokenResponse } from "./oauth";

export interface HealthConnectionView {
  /** The Google OAuth client is configured on the server. */
  available: boolean;
  state: "disconnected" | "connected" | "reconnect";
  lastSyncAt: string | null;
  summary: HealthConnectionRow["summary"];
  lastError: string | null;
  /** Requested health scopes the user did not grant. */
  missingScopes: string[];
}

export async function getHealthConnectionRow(userId: string): Promise<HealthConnectionRow | null> {
  const [row] = await getDb().select().from(healthConnections).where(eq(healthConnections.userId, userId)).limit(1);
  return row ?? null;
}

export async function getHealthConnection(userId: string): Promise<HealthConnectionView> {
  const available = isHealthAvailable();
  const [row, tokens] = await Promise.all([getHealthConnectionRow(userId), getOAuthTokens(userId, HEALTH_PROVIDER)]);
  const base = { available, lastSyncAt: row?.lastSyncAt?.toISOString() ?? null, summary: row?.summary ?? {}, lastError: row?.lastError ?? null };
  if (!row) return { ...base, state: "disconnected", missingScopes: [] };
  // Tokens unreadable (secret rotated) or gone: the user must connect again.
  if (!tokens?.refreshToken || row.status === "reconnect") return { ...base, state: "reconnect", missingScopes: [] };
  const granted = new Set(tokens.scope.split(/\s+/));
  return { ...base, state: "connected", missingScopes: REQUESTED_SCOPES.filter((s) => !granted.has(s)) };
}

/** OAuth callback: stores the tokens and (re)activates the connection, keeping the sync cursors. */
export async function saveHealthConnection(userId: string, tokens: TokenResponse, lastError: string | null = null): Promise<void> {
  const previous = await getOAuthTokens(userId, HEALTH_PROVIDER);
  await saveOAuthTokens(userId, HEALTH_PROVIDER, {
    accessToken: tokens.accessToken,
    // Google only returns a refresh token on consent; keep the old one otherwise.
    refreshToken: tokens.refreshToken ?? previous?.refreshToken ?? null,
    expiresAt: tokens.expiresAt,
    scope: tokens.scope,
  });
  const values = { status: "connected" as const, lastError, lastAttemptAt: null, updatedAt: new Date() };
  await getDb()
    .insert(healthConnections)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: healthConnections.userId, set: values });
}

export async function markNeedsReconnect(userId: string, message: string): Promise<void> {
  await getDb()
    .update(healthConnections)
    .set({ status: "reconnect", lastError: message, updatedAt: new Date() })
    .where(eq(healthConnections.userId, userId));
}

/**
 * "Desconectar": revokes the grant at Google (best effort) and deletes the tokens and the
 * sync state. Imported workouts, weights and daily metrics are kept.
 */
export async function disconnectHealth(userId: string, fetchFn: FetchFn = fetch): Promise<{ revoked: boolean }> {
  const tokens = await getOAuthTokens(userId, HEALTH_PROVIDER);
  const token = tokens?.refreshToken ?? tokens?.accessToken;
  const revoked = token ? await revokeToken(token, fetchFn) : false;
  await deleteOAuthTokens(userId, HEALTH_PROVIDER);
  await getDb().delete(healthConnections).where(eq(healthConnections.userId, userId));
  return { revoked };
}

/**
 * Claims the right to sync now: atomically stamps last_attempt_at unless another sync
 * started less than `minIntervalMs` ago. Null = throttled (or no connection).
 */
export async function claimSyncSlot(userId: string, minIntervalMs: number, now: Date = new Date()): Promise<HealthConnectionRow | null> {
  const threshold = new Date(now.getTime() - minIntervalMs);
  const [row] = await getDb()
    .update(healthConnections)
    .set({ lastAttemptAt: now })
    .where(
      and(
        eq(healthConnections.userId, userId),
        eq(healthConnections.status, "connected"),
        or(isNull(healthConnections.lastAttemptAt), lt(healthConnections.lastAttemptAt, threshold)),
      ),
    )
    .returning();
  return row ?? null;
}

export async function finishSync(
  userId: string,
  update: Pick<HealthConnectionRow, "cursors" | "summary" | "lastError"> & { lastSyncAt?: Date },
): Promise<void> {
  await getDb()
    .update(healthConnections)
    .set({ ...update, updatedAt: new Date() })
    .where(eq(healthConnections.userId, userId));
}
