import { describe, expect, it } from "vitest";
import { canonicalOrigin, canonicalRedirectUrl, isLocalOrInternalHost, requestHost } from "./canonicalHost";

const ENV = { APP_URL: "https://app.tntdeluxe.com" };
const OLD = "jamgym-app.jknqus.easypanel.host";

describe("canonicalOrigin", () => {
  it("prefers APP_URL, falls back to AUTH_URL and ignores malformed or non-http values", () => {
    expect(canonicalOrigin({ APP_URL: "https://app.tntdeluxe.com/some/path" })?.origin).toBe("https://app.tntdeluxe.com");
    expect(canonicalOrigin({ AUTH_URL: "https://auth.example.com" })?.origin).toBe("https://auth.example.com");
    expect(canonicalOrigin({ APP_URL: "not a url", AUTH_URL: "https://auth.example.com" })?.origin).toBe("https://auth.example.com");
    expect(canonicalOrigin({ APP_URL: "ftp://files.example.com" })).toBeNull();
    expect(canonicalOrigin({})).toBeNull();
  });
});

describe("requestHost", () => {
  it("uses the first X-Forwarded-Host, else Host, lowercased", () => {
    expect(requestHost(new Headers({ host: "0.0.0.0:3000", "x-forwarded-host": "App.TNTDeluxe.com, proxy" }))).toBe("app.tntdeluxe.com");
    expect(requestHost(new Headers({ host: `${OLD}.` }))).toBe(OLD);
    expect(requestHost(new Headers())).toBeNull();
  });
});

describe("isLocalOrInternalHost", () => {
  it("recognizes local, IP and dotless hosts", () => {
    for (const host of ["localhost", "localhost:3000", "app.localhost", "127.0.0.1:3000", "0.0.0.0", "10.0.1.7", "[::1]:3000", "jamgym_app:3000"]) {
      expect(isLocalOrInternalHost(host), host).toBe(true);
    }
    for (const host of [OLD, "app.tntdeluxe.com", "app.tntdeluxe.com:443"]) {
      expect(isLocalOrInternalHost(host), host).toBe(false);
    }
  });
});

describe("canonicalRedirectUrl", () => {
  it("redirects the old public host to the same path and query on the canonical origin", () => {
    expect(canonicalRedirectUrl(OLD, "/rutina?dia=2", ENV)).toBe("https://app.tntdeluxe.com/rutina?dia=2");
    expect(canonicalRedirectUrl(OLD, "/", ENV)).toBe("https://app.tntdeluxe.com/");
    expect(canonicalRedirectUrl(OLD, "/api/auth/callback/google?code=x", ENV)).toBe("https://app.tntdeluxe.com/api/auth/callback/google?code=x");
  });

  it("serves the canonical host itself", () => {
    expect(canonicalRedirectUrl("app.tntdeluxe.com", "/coach", ENV)).toBeNull();
  });

  it("never redirects local or internal hosts", () => {
    expect(canonicalRedirectUrl("localhost:3000", "/", ENV)).toBeNull();
    expect(canonicalRedirectUrl("127.0.0.1:3000", "/", ENV)).toBeNull();
    expect(canonicalRedirectUrl("0.0.0.0:3000", "/", ENV)).toBeNull();
  });

  it("does nothing without a canonical URL or a host", () => {
    expect(canonicalRedirectUrl(OLD, "/", {})).toBeNull();
    expect(canonicalRedirectUrl(null, "/", ENV)).toBeNull();
  });

  it("keeps crafted paths on the canonical origin", () => {
    expect(canonicalRedirectUrl(OLD, "//evil.example/x", ENV)).toBe("https://app.tntdeluxe.com//evil.example/x");
  });
});
