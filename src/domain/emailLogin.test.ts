import { describe, expect, it } from "vitest";
import {
  EMAIL_LOGIN_COOKIE_MAX_AGE_S,
  EMAIL_LOGIN_TTL_MINUTES,
  emailLoginCookieOptions,
  emailLoginExpiry,
  isLoginChallengeId,
  maskEmail,
  nameFromEmail,
  normalizeLoginEmail,
} from "./emailLogin";

describe("email sign-in helpers", () => {
  it("normalises the email like TNT (trim, lower-case, at most 254 characters) and rejects malformed input", () => {
    expect(normalizeLoginEmail("  Ana.Perez@Example.COM ")).toBe("ana.perez@example.com");
    expect(normalizeLoginEmail("ana@example")).toBeNull();
    expect(normalizeLoginEmail("no-at-sign.example.com")).toBeNull();
    expect(normalizeLoginEmail("two words@example.com")).toBeNull();
    expect(normalizeLoginEmail("")).toBeNull();
    expect(normalizeLoginEmail(undefined)).toBeNull();
    expect(normalizeLoginEmail(42)).toBeNull();
    expect(normalizeLoginEmail(`${"a".repeat(250)}@example.com`)).toBeNull();
  });

  it("masks the typed email", () => {
    expect(maskEmail("juan@hotmail.com")).toBe("j***@hotmail.com");
    expect(maskEmail("a@example.com")).toBe("a***@example.com");
    expect(maskEmail("broken")).toBe("***");
  });

  it("names a new account from the email's local part", () => {
    expect(nameFromEmail("ana.perez@example.com")).toBe("ana.perez");
    expect(nameFromEmail("@example.com")).toBe("Socio");
  });

  it("expires after the TTL, or at TNT's earlier valid expiry", () => {
    const now = new Date("2026-12-13T10:00:00.000Z");
    const ttl = new Date(now.getTime() + EMAIL_LOGIN_TTL_MINUTES * 60_000);
    expect(emailLoginExpiry(now, undefined)).toEqual(ttl);
    expect(emailLoginExpiry(now, "2026-12-13T10:05:00.000Z")).toEqual(new Date("2026-12-13T10:05:00.000Z"));
    expect(emailLoginExpiry(now, "2026-12-13T11:00:00.000Z")).toEqual(ttl);
    expect(emailLoginExpiry(now, "2026-12-13T09:00:00.000Z")).toEqual(ttl);
    expect(emailLoginExpiry(now, "not a date")).toEqual(ttl);
  });

  it("accepts only UUID pre-login ids", () => {
    expect(isLoginChallengeId("0b6f3c2e-8a51-4d0c-9a7e-2f1f4b9a6c11")).toBe(true);
    expect(isLoginChallengeId("ana@example.com")).toBe(false);
    expect(isLoginChallengeId("")).toBe(false);
    expect(isLoginChallengeId(null)).toBe(false);
  });

  it("cookie: httpOnly, Secure (except local development), SameSite=Lax, /login only, short-lived", () => {
    expect(emailLoginCookieOptions("production")).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/login",
      maxAge: EMAIL_LOGIN_COOKIE_MAX_AGE_S,
    });
    expect(emailLoginCookieOptions("test").secure).toBe(true);
    expect(emailLoginCookieOptions("development").secure).toBe(false);
    expect(EMAIL_LOGIN_COOKIE_MAX_AGE_S).toBeLessThanOrEqual(30 * 60);
  });
});
