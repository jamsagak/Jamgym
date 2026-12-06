import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, tokenSecret } from "./crypto";

describe("token encryption at rest", () => {
  it("round-trips and never stores the plain value", () => {
    const enc = encryptSecret("ya29.token-value", "secret-a");
    expect(enc).not.toContain("ya29");
    expect(enc.startsWith("v1.")).toBe(true);
    expect(decryptSecret(enc, "secret-a")).toBe("ya29.token-value");
    // Random IV: same input, different ciphertext.
    expect(encryptSecret("ya29.token-value", "secret-a")).not.toBe(enc);
  });

  it("rejects another secret and tampering", () => {
    const enc = encryptSecret("refresh", "secret-a");
    expect(() => decryptSecret(enc, "secret-b")).toThrow();
    const parts = enc.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join("."), "secret-a")).toThrow();
  });

  it("prefers TOKEN_ENCRYPTION_KEY and requires a secret", () => {
    expect(tokenSecret({ TOKEN_ENCRYPTION_KEY: "k", AUTH_SECRET: "a" })).toBe("k");
    expect(tokenSecret({ AUTH_SECRET: "a" })).toBe("a");
    expect(() => tokenSecret({})).toThrow();
  });
});
