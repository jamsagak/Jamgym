import { describe, expect, it } from "vitest";
import { iosInstallBrowser } from "./installStore";

const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const CHROME_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const INSTAGRAM_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.0";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

describe("iosInstallBrowser", () => {
  it("guides iPhone Safari and Chrome", () => {
    expect(iosInstallBrowser(SAFARI_IPHONE, 5)).toBe("safari");
    expect(iosInstallBrowser(CHROME_IPHONE, 5)).toBe("chrome");
  });

  it("treats an iPad with a desktop user agent as iOS Safari", () => {
    expect(iosInstallBrowser(IPAD_DESKTOP_UA, 5)).toBe("safari");
    expect(iosInstallBrowser(IPAD_DESKTOP_UA, 0)).toBeNull(); // a real Mac
  });

  it("offers nothing in in-app browsers or outside iOS", () => {
    expect(iosInstallBrowser(INSTAGRAM_IPHONE, 5)).toBeNull();
    expect(iosInstallBrowser(ANDROID_CHROME, 5)).toBeNull();
  });
});
