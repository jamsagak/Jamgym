"use client";

/**
 * Browser side of Web Push: whether this device can get pushes, and subscribing/unsubscribing
 * it. Permission is ONLY requested from a tap (subscribePush). The subscription is stored on the
 * server through /api/push/subscription (the service worker uses the same route when the
 * browser rotates it).
 */
import { iosInstallBrowser, isStandalone } from "@/components/pwa/installStore";

/**
 * - "unsupported": this browser cannot receive pushes.
 * - "ios-install": iPhone/iPad outside the installed app (Safari only delivers pushes to web apps
 *   added to the home screen).
 * - "denied": the person blocked notifications for this site (only the browser settings undo it).
 * - "default": never asked. "granted": allowed (subscribed or not).
 */
export type PushSupport = "unsupported" | "ios-install" | "denied" | "default" | "granted";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const ios = iosInstallBrowser(window.navigator.userAgent, window.navigator.maxTouchPoints);
  if (ios && !isStandalone()) return "ios-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  const permission = Notification.permission;
  return permission === "denied" ? "denied" : permission === "granted" ? "granted" : "default";
}

/** The VAPID public key (base64url) as the bytes pushManager.subscribe expects. */
export function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = `${base64url}${"=".repeat((4 - (base64url.length % 4)) % 4)}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * The ACTIVE service worker registration (subscribing needs one). Registers /sw.js when missing
 * (development skips it on load).
 */
async function registration(): Promise<ServiceWorkerRegistration> {
  if (!(await navigator.serviceWorker.getRegistration())) await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

/** This device's current push subscription, if any (never registers a worker nor asks anything). */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() === "unsupported" || !("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options.applicationServerKey;
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

export type SubscribeResult = "subscribed" | "denied" | "unsupported" | "error";

/**
 * Asks for permission (from a tap only), subscribes this device with `publicKey` and stores it
 * on the server.
 */
export async function subscribePush(publicKey: string): Promise<SubscribeResult> {
  const support = pushSupport();
  if (support === "unsupported" || support === "ios-install") return "unsupported";
  try {
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") return permission === "denied" ? "denied" : "error";
    const reg = await registration();
    const key = applicationServerKey(publicKey);
    let subscription = await reg.pushManager.getSubscription();
    // A subscription made with another key (the keys were rotated) cannot receive our pushes.
    if (subscription && !sameKey(subscription, key)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const response = await fetch("/api/push/subscription", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    });
    return response.ok ? "subscribed" : "error";
  } catch {
    return "error";
  }
}

/** Turns pushes off on this device: removes it on the server and unsubscribes the browser. */
export async function unsubscribePush(): Promise<boolean> {
  try {
    const subscription = await currentSubscription();
    if (!subscription) return true;
    await fetch("/api/push/subscription", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
    await subscription.unsubscribe();
    return true;
  } catch {
    return false;
  }
}
