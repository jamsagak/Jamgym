import { describe, expect, it } from "vitest";
import { createSessionToken, isAuthEnabled, safeEqual, verifySessionToken } from "./auth";

describe("session tokens", () => {
  it("verifies a token signed with the same secret", async () => {
    const token = await createSessionToken("secret");
    expect(await verifySessionToken(token, "secret")).toBe(true);
  });

  it("rejects wrong secrets, tampering, expiry and garbage", async () => {
    const token = await createSessionToken("secret", 1_000);
    expect(await verifySessionToken(token, "other", 1_000)).toBe(false);
    expect(await verifySessionToken(token.replace(/^\d/, "9"), "secret", 1_000)).toBe(false);
    expect(await verifySessionToken(token, "secret", Date.now() + 1e12)).toBe(false);
    expect(await verifySessionToken("nope", "secret")).toBe(false);
    expect(await verifySessionToken(undefined, "secret")).toBe(false);
    expect(await verifySessionToken(token, "", 1_000)).toBe(false);
  });

  it("safeEqual and isAuthEnabled", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(isAuthEnabled({ APP_PASSWORD: "x" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(isAuthEnabled({} as unknown as NodeJS.ProcessEnv)).toBe(false);
  });
});
