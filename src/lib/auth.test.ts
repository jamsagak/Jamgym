import { describe, expect, it } from "vitest";
import {
  adminEmails,
  authMode,
  authSecret,
  coachCaps,
  coachDailyLimit,
  isAdminEmail,
  isDevLoginEnabled,
  isPublicPath,
  isValidEmail,
  safeEqual,
  safeNextPath,
} from "./auth";

describe("auth modes", () => {
  it("Google wins when fully configured; the password is only the fallback", () => {
    expect(authMode({ AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "s", APP_PASSWORD: "p" })).toBe("google");
    expect(authMode({ AUTH_GOOGLE_ID: "id", APP_PASSWORD: "p" })).toBe("password");
    expect(authMode({ AUTH_GOOGLE_ID: " ", AUTH_GOOGLE_SECRET: "s", APP_PASSWORD: "p" })).toBe("password");
    expect(authMode({})).toBe("none");
  });

  it("the dev test sign-in exists only in development without auth configured", () => {
    expect(isDevLoginEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(isDevLoginEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(isDevLoginEnabled({ NODE_ENV: "development", APP_PASSWORD: "p" })).toBe(false);
    expect(authSecret({ NODE_ENV: "production" })).toBeUndefined();
    expect(authSecret({ NODE_ENV: "development" })).toBeTruthy();
    expect(authSecret({ NODE_ENV: "production", AUTH_SECRET: "x" })).toBe("x");
  });

  it("ADMIN_EMAILS is comma-separated and case-insensitive", () => {
    const env = { ADMIN_EMAILS: " Owner@Example.com, ,second@example.org" };
    expect(adminEmails(env)).toEqual(["owner@example.com", "second@example.org"]);
    expect(isAdminEmail("OWNER@example.com", env)).toBe(true);
    expect(isAdminEmail("friend@example.com", env)).toBe(false);
    expect(isAdminEmail(null, env)).toBe(false);
  });

  it("COACH_DAILY_LIMIT defaults to 20", () => {
    expect(coachDailyLimit({})).toBe(20);
    expect(coachDailyLimit({ COACH_DAILY_LIMIT: "5" })).toBe(5);
    expect(coachDailyLimit({ COACH_DAILY_LIMIT: "nope" })).toBe(20);
  });

  it("coach spend caps: defaults, numbers, \"off\" and the admin switch", () => {
    expect(coachCaps({})).toEqual({ dailyMessages: 20, dailyUsd: 0.5, monthlyUsd: 5, includeAdmins: false });
    expect(coachCaps({ COACH_DAILY_USD_CAP: "1.25", COACH_MONTHLY_USD_CAP: "off", COACH_CAPS_INCLUDE_ADMINS: "TRUE" })).toEqual({
      dailyMessages: 20,
      dailyUsd: 1.25,
      monthlyUsd: null,
      includeAdmins: true,
    });
    expect(coachCaps({ COACH_DAILY_USD_CAP: "-1", COACH_MONTHLY_USD_CAP: "abc" })).toMatchObject({ dailyUsd: 0.5, monthlyUsd: 5 });
    expect(coachCaps({ COACH_DAILY_USD_CAP: "0" }).dailyUsd).toBe(0);
  });
});

describe("helpers", () => {
  it("safeEqual", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });

  it("only local post-login redirects", () => {
    expect(safeNextPath("/rutina?semana=1")).toBe("/rutina?semana=1");
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath(undefined)).toBe("/");
  });

  it("public paths: login, the no-invitation page, Auth.js routes and exercise demos only", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/sin-invitacion")).toBe(true);
    expect(isPublicPath("/api/auth/callback/google")).toBe(true);
    expect(isPublicPath("/api/chat")).toBe(false);
    expect(isPublicPath("/api/authx")).toBe(false);
    expect(isPublicPath("/api/media/00000000-0000-4000-8000-000000000000")).toBe(true);
    expect(isPublicPath("/api/mediax")).toBe(false);
    expect(isPublicPath("/api/admin/exercise-media")).toBe(false);
    expect(isPublicPath("/")).toBe(false);
  });

  it("isValidEmail", () => {
    expect(isValidEmail("friend@example.com")).toBe(true);
    expect(isValidEmail("nope")).toBe(false);
    expect(isValidEmail("a b@example.com")).toBe(false);
  });
});
