"use client";

import { useEffect, useState } from "react";
import { haptic } from "@/lib/haptics";

/**
 * Keeps the screen on while `active` (Screen Wake Lock API). The lock is released by
 * the browser when the page is hidden, so it is re-acquired when it becomes visible.
 * Graceful no-op where the API is missing or the request is refused.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (cancelled) void lock.release();
        else sentinel = lock;
      } catch {
        // Battery saver, unsupported or not allowed: training works without it.
      }
    };
    void acquire();
    const onVisibility = () => void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      void sentinel?.release().catch(() => undefined);
    };
  }, [active]);
}

/**
 * Current time, re-rendered every `intervalMs` while `active` and immediately when the
 * page becomes visible again (timers are throttled in the background; values derived
 * from timestamps stay correct).
 */
export function useNow(active: boolean, intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [active, intervalMs]);
  return now;
}

/** Vibration on Android, haptic taps on the iPhones that allow it (see src/lib/haptics.ts). */
export function vibrate(pattern: number | number[]): void {
  haptic(pattern);
}

let audio: AudioContext | null = null;

/** Creates/resumes the audio context; call it from a user gesture so iOS allows the end-of-rest beep. */
export function unlockAudio(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    if (audio.state === "suspended") void audio.resume();
  } catch {
    audio = null;
  }
}

/** Two short beeps (Web Audio). Silent when audio is unavailable. */
export function beep(): void {
  try {
    unlockAudio();
    if (!audio) return;
    const ctx = audio;
    [0, 0.25].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      const start = ctx.currentTime + offset;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.2);
    });
  } catch {
    // ignore
  }
}
