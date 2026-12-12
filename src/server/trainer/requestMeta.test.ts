import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const { clientIpFromHeaders } = await import("./requestMeta");

describe("clientIpFromHeaders (trainer audit log)", () => {
  it("prefers X-Real-IP, which the proxy overwrites", () => {
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4, 203.0.113.7" }))).toBe("203.0.113.7");
  });

  it("otherwise takes the rightmost X-Forwarded-For hop (the one the proxy appended), never the client-forged leftmost", () => {
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "1.2.3.4, 198.51.100.20" }))).toBe("198.51.100.20");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": " 198.51.100.20 , " }))).toBe("198.51.100.20");
  });

  it("null without proxy headers", () => {
    expect(clientIpFromHeaders(new Headers())).toBeNull();
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": " ", "x-forwarded-for": "" }))).toBeNull();
  });
});
