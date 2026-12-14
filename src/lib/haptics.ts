/**
 * Phone haptics from the web app.
 *
 * - Android (Chrome and the installed app): the Vibration API with the given pattern. Chrome
 *   only vibrates after the person has tapped the page once (sticky activation).
 * - iPhone: Safari has no Vibration API. Toggling a hidden `<input type="checkbox" switch>`
 *   through its label gives one system haptic tap on the iOS versions that allow it (iOS 18
 *   up to 26.4; later versions may ignore it). Best effort: it simply does nothing elsewhere.
 */

/** Pulses in a vibration pattern (`[on, off, on, …]`): one haptic tap per "on" step. */
export function pulseCount(pattern: number | readonly number[]): number {
  if (typeof pattern === "number") return pattern > 0 ? 1 : 0;
  return pattern.filter((ms, i) => i % 2 === 0 && ms > 0).length;
}

/** Gap between two iOS haptic taps, so a two-pulse pattern feels like two pulses. */
const IOS_TAP_GAP_MS = 140;

function iosHapticTap(): void {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("switch", "");
  label.setAttribute("aria-hidden", "true");
  label.style.cssText = "position:fixed;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;left:-9999px;top:0";
  label.appendChild(input);
  document.body.appendChild(label);
  try {
    label.click();
  } finally {
    label.remove();
  }
}

/** Vibrates (Android) or plays haptic taps (iPhone, where supported). Never throws. */
export function haptic(pattern: number | number[]): void {
  if (typeof window === "undefined") return;
  try {
    if (typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
      return;
    }
    const taps = Math.min(pulseCount(pattern), 3);
    for (let i = 0; i < taps; i++) window.setTimeout(iosHapticTap, i * IOS_TAP_GAP_MS);
  } catch {
    // Not supported.
  }
}
