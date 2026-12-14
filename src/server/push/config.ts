/**
 * Web Push configuration (VAPID). Push is OFF unless all three variables are set:
 *
 * - VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY: the key pair (`npx web-push generate-vapid-keys`).
 *   The public key reaches the browser as a server component prop (not NEXT_PUBLIC_*), so it
 *   can change without a rebuild.
 * - VAPID_SUBJECT: a contact for the push services, `mailto:` address or `https://` URL.
 *
 * With push off nothing fails: the opt-in card and the Perfil section hide, the scheduler
 * never starts and event pushes are not queued. In-app notifications keep working.
 */

export interface PushConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** The VAPID configuration, or null when push is off (a variable missing or the subject invalid). */
export function getPushConfig(env: Record<string, string | undefined> = process.env): PushConfig | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  if (!/^(mailto:|https:\/\/)/.test(subject)) return null;
  return { publicKey, privateKey, subject };
}

/** Whether Web Push is configured on this server. */
export function isPushConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return getPushConfig(env) !== null;
}

/** The public VAPID key for the browser's `pushManager.subscribe`, or null when push is off. */
export function pushPublicKey(): string | null {
  return getPushConfig()?.publicKey ?? null;
}
