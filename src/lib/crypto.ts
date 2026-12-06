/**
 * Encryption at rest for per-user OAuth tokens (AES-256-GCM, Node only).
 * Key: HKDF-SHA256 of TOKEN_ENCRYPTION_KEY (or AUTH_SECRET when unset). Rotating the
 * secret makes stored tokens unreadable, so the user simply reconnects the integration.
 * Format: `v1.<iv>.<tag>.<ciphertext>` (base64url).
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const INFO = "jamgym oauth tokens v1";

function keyFrom(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "jamgym", INFO, 32));
}

export function tokenSecret(env: Record<string, string | undefined> = process.env): string {
  const secret = env.TOKEN_ENCRYPTION_KEY?.trim() || env.AUTH_SECRET?.trim();
  if (!secret) throw new Error("TOKEN_ENCRYPTION_KEY or AUTH_SECRET is required to store OAuth tokens");
  return secret;
}

export function encryptSecret(plain: string, secret: string = tokenSecret()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

/** Throws when the value was tampered with or encrypted with another secret. */
export function decryptSecret(value: string, secret: string = tokenSecret()): string {
  const [version, iv, tag, data] = value.split(".");
  if (version !== "v1" || !iv || !tag || data === undefined) throw new Error("Unsupported encrypted value");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
