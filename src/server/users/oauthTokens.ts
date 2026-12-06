/**
 * Per-user OAuth tokens for extra scopes (groundwork for a Google Health sync with the
 * same Google OAuth client). Stored encrypted at rest; only the owning user's id is
 * ever used as the key, so one user can never read another's tokens.
 */
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { oauthTokens } from "@/db/schema";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

export interface OAuthTokenSet {
  accessToken: string | null;
  refreshToken: string | null;
  expiresAt: Date | null;
  /** Space-separated scopes. */
  scope: string;
}

export async function saveOAuthTokens(userId: string, provider: string, tokens: OAuthTokenSet): Promise<void> {
  const values = {
    scope: tokens.scope,
    accessTokenEnc: tokens.accessToken ? encryptSecret(tokens.accessToken) : null,
    refreshTokenEnc: tokens.refreshToken ? encryptSecret(tokens.refreshToken) : null,
    expiresAt: tokens.expiresAt,
    updatedAt: new Date(),
  };
  await getDb()
    .insert(oauthTokens)
    .values({ userId, provider, ...values })
    .onConflictDoUpdate({ target: [oauthTokens.userId, oauthTokens.provider], set: values });
}

/** Null when the user never connected the provider (or the secret changed: reconnect). */
export async function getOAuthTokens(userId: string, provider: string): Promise<OAuthTokenSet | null> {
  const [row] = await getDb()
    .select()
    .from(oauthTokens)
    .where(and(eq(oauthTokens.userId, userId), eq(oauthTokens.provider, provider)))
    .limit(1);
  if (!row) return null;
  try {
    return {
      accessToken: row.accessTokenEnc ? decryptSecret(row.accessTokenEnc) : null,
      refreshToken: row.refreshTokenEnc ? decryptSecret(row.refreshTokenEnc) : null,
      expiresAt: row.expiresAt,
      scope: row.scope,
    };
  } catch {
    return null;
  }
}

export async function deleteOAuthTokens(userId: string, provider: string): Promise<void> {
  await getDb()
    .delete(oauthTokens)
    .where(and(eq(oauthTokens.userId, userId), eq(oauthTokens.provider, provider)));
}
