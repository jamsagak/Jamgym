/**
 * The port to the push services (FCM, Mozilla, Apple…): one encrypted message to one
 * subscription. Production uses the `web-push` library with the VAPID keys; tests inject a
 * fake sender (setPushSenderForTests) so no network call is ever made.
 */
import { getPushConfig } from "./config";

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Result of one delivery: `gone` = the push service no longer knows the subscription (404/410). */
export type PushDelivery = { status: "ok" } | { status: "gone" } | { status: "error"; statusCode: number | null };

export interface PushSender {
  send(target: PushTarget, payload: string): Promise<PushDelivery>;
}

/** Seconds the push service keeps an undelivered message (phone off): reminders are stale after a few hours. */
const PUSH_TTL_SECONDS = 6 * 60 * 60;

function webPushSender(): PushSender | null {
  const config = getPushConfig();
  if (!config) return null;
  return {
    async send(target, payload) {
      const webpush = (await import("web-push")).default;
      try {
        await webpush.sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, payload, {
          TTL: PUSH_TTL_SECONDS,
          urgency: "normal",
          vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
        });
        return { status: "ok" };
      } catch (error) {
        const statusCode = typeof (error as { statusCode?: unknown }).statusCode === "number" ? (error as { statusCode: number }).statusCode : null;
        if (statusCode === 404 || statusCode === 410) return { status: "gone" };
        return { status: "error", statusCode };
      }
    },
  };
}

let testSender: PushSender | null | undefined;

/** The sender in use: the test fake when set, else web-push (null when push is not configured). */
export function getPushSender(): PushSender | null {
  if (testSender !== undefined) return testSender;
  return webPushSender();
}

/** Tests only: inject a fake sender (undefined restores the real one). */
export function setPushSenderForTests(sender: PushSender | null | undefined): void {
  testSender = sender;
}
