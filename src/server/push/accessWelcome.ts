/**
 * The welcome push after a granted door scan (kind "access"): the same words as the /acceso
 * overlay, sent to the member's own phones so they vibrate and sound (iPhone included, where
 * the web cannot vibrate). Triggered by the /acceso poll when it sees a fresh granted event;
 * the event id is the dedupe key, so polls, tabs and devices send it once.
 */
import { after } from "next/server";
import { ACCESS_PUSH_MAX_AGE_MS, accessWelcomePush, firstNameOf, type AccessPushEvent } from "@/domain/accessWelcome";
import { getProfile } from "../athlete/service";
import { isPushConfigured } from "./config";
import { sendToUser, type PushDeps, type PushOutcome } from "./service";

/**
 * Events this process already handled (userId|eventId → time): the page polls every 3 s
 * while the QR is open, and push_log's dedupe would otherwise cost a few queries per poll.
 * In memory only, never logged; entries expire with the freshness window.
 */
const handled = new Map<string, number>();
const HANDLED_TTL_MS = ACCESS_PUSH_MAX_AGE_MS + 60_000;

function firstTime(key: string, now: number): boolean {
  for (const [k, at] of handled) if (now - at > HANDLED_TTL_MS) handled.delete(k);
  if (handled.has(key)) return false;
  handled.set(key, now);
  return true;
}

/** Tests only: forget the handled events. */
export function resetAccessWelcomeMemo(): void {
  handled.clear();
}

/** Sends the welcome for `event` if it is a fresh granted scan. Never throws. */
export async function sendAccessWelcomePush(
  user: { id: string; name: string | null },
  event: AccessPushEvent,
  deps: PushDeps = {},
): Promise<PushOutcome | null> {
  if (deps.sender === undefined && !isPushConfigured()) return null;
  const now = deps.now ?? new Date();
  if (!accessWelcomePush(null, event, now)) return null;
  if (!firstTime(`${user.id}|${event.id}`, now.getTime())) return null;
  try {
    const profile = await getProfile(user.id).catch(() => null);
    const message = accessWelcomePush(firstNameOf(profile?.name) ?? firstNameOf(user.name), event, now);
    return message ? await sendToUser(user.id, message, deps) : null;
  } catch {
    return null;
  }
}

/**
 * Queues the welcome push once the poll's response is sent (the welcome on screen never waits
 * for it). Outside a request scope (scripts, tests) it runs at once instead. Never throws.
 */
export function queueAccessWelcomePush(user: { id: string; name: string | null }, event: AccessPushEvent): void {
  if (event.outcome !== "granted") return;
  const run = () => sendAccessWelcomePush(user, event).then(() => undefined);
  try {
    after(run);
  } catch {
    void run();
  }
}
