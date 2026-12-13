/**
 * The device's offline copy of the access QR (localStorage). Written by /acceso when
 * TNT confirms the pass online; cleared on sign-out (SignOutForm), on the blocking screen
 * when TNT says the membership is not current (ForgetSavedAccessQr), and whenever /acceso
 * hears that the person is unlinked or no longer a member. The offline page of the service worker
 * (public/sw.js) reads the same key, so keep the shape in sync with it.
 *
 * Never sent anywhere: no analytics, logs, coach, friends or notifications.
 */
export const ACCESS_STORAGE_KEY = "jamgym.access.v1";

export interface StoredAccessPass {
  userId: string;
  memberName: string;
  memberCode: string;
  statusLabel: string;
  /** SVG of the QR (generated on the device from TNT's payload). */
  svg: string;
  savedAt: string;
}

export function saveAccessPass(pass: StoredAccessPass): void {
  try {
    localStorage.setItem(ACCESS_STORAGE_KEY, JSON.stringify(pass));
  } catch {
    // Private mode / storage full: the QR still shows online.
  }
}

export function loadAccessPass(userId: string): StoredAccessPass | null {
  try {
    const raw = localStorage.getItem(ACCESS_STORAGE_KEY);
    if (!raw) return null;
    const pass = JSON.parse(raw) as StoredAccessPass;
    return pass.userId === userId && typeof pass.svg === "string" && pass.svg.startsWith("<svg") ? pass : null;
  } catch {
    return null;
  }
}

/** Last snapshot handed out, so an unchanged localStorage value yields the same object. */
let snapshot: { raw: string | null; userId: string; pass: StoredAccessPass | null } | null = null;

/**
 * loadAccessPass with a stable identity while the stored value does not change, as
 * useSyncExternalStore requires (a fresh parse on every render would loop).
 */
export function readAccessPassSnapshot(userId: string): StoredAccessPass | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(ACCESS_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!snapshot || snapshot.raw !== raw || snapshot.userId !== userId) snapshot = { raw, userId, pass: loadAccessPass(userId) };
  return snapshot.pass;
}

export function clearAccessPass(): void {
  try {
    localStorage.removeItem(ACCESS_STORAGE_KEY);
  } catch {
    // Nothing stored.
  }
}
