/**
 * Single-user session cookie: `<expiresAtMs>.<hex HMAC-SHA256(AUTH_SECRET, expiresAtMs)>`.
 * Uses Web Crypto so it works in both the Edge middleware and Node.
 */
export const SESSION_COOKIE = "jamgym_session";
export const SESSION_MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days

export function isAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.APP_PASSWORD);
}

async function hmacHex(secret: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function createSessionToken(secret: string, now = Date.now()): Promise<string> {
  const expires = String(now + SESSION_MAX_AGE_S * 1000);
  return `${expires}.${await hmacHex(secret, expires)}`;
}

export async function verifySessionToken(token: string | undefined, secret: string, now = Date.now()): Promise<boolean> {
  if (!token || !secret) return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature || !/^\d+$/.test(expires)) return false;
  if (Number(expires) < now) return false;
  return safeEqual(signature, await hmacHex(secret, expires));
}
