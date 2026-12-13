import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import nextConfig, { securityHeaders } from "../../next.config";

const byKey = (headers: Array<{ key: string; value: string }>) => Object.fromEntries(headers.map((h) => [h.key, h.value]));

describe("security headers (CC-02)", () => {
  it("forbid framing, sniffing and leaking full referrers", () => {
    const headers = byKey(securityHeaders({ NODE_ENV: "production" }));
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Permissions-Policy"]).toContain("camera=(self)");
    expect(headers["Strict-Transport-Security"]).toMatch(/^max-age=\d+/);
  });

  it("never restrict scripts, images or connections (Next, Google sign-in, guide images, service worker)", () => {
    const csp = byKey(securityHeaders({ NODE_ENV: "production" }))["Content-Security-Policy"]!;
    for (const directive of ["script-src", "default-src", "img-src", "connect-src", "form-action", "worker-src"]) {
      expect(csp).not.toContain(directive);
    }
  });

  it("HSTS only in production", () => {
    expect(byKey(securityHeaders({ NODE_ENV: "development" }))["Strict-Transport-Security"]).toBeUndefined();
  });

  it("apply to every path", async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toEqual([expect.objectContaining({ source: "/:path*" })]);
  });
});

describe("robots.txt (CC-04)", () => {
  it("disallows all crawling", () => {
    const robots = readFileSync("public/robots.txt", "utf8");
    expect(robots).toMatch(/User-agent: \*\s+Disallow: \/\s*$/);
  });
});
