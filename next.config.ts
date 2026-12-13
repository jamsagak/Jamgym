import type { NextConfig } from "next";

/**
 * Security headers for every response. No script CSP on purpose: Next's inline bootstrap
 * scripts would need nonces on every page. The CSP only covers what is safe without them:
 * no framing (clickjacking), no <base> hijack and no plugins. Google sign-in is a top-level
 * redirect, guide images are plain <img> from raw.githubusercontent.com and the service
 * worker is same-origin, so none of them is affected.
 */
export function securityHeaders(env: Record<string, string | undefined> = process.env): Array<{ key: string; value: string }> {
  const headers = [
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Camera stays allowed for the avatar photo input; the app never uses the rest.
    { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
  ];
  // HSTS only in production (served over HTTPS behind the proxy); never pin localhost.
  if (env.NODE_ENV === "production") {
    headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000" });
  }
  return headers;
}

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders() }];
  },
  experimental: {
    // Client router cache for dynamic pages (Next 15 default: 0 s, so every tab tap waited
    // for a server render). A tab visited in the last 30 s now shows at once. The user's own
    // changes still show immediately: every data-changing server action calls revalidatePath
    // (or sets a cookie) and client mutations through API routes call router.refresh(), and
    // both clear this whole cache. Only changes made by others (a friend's activity, a new
    // notification, the TNT membership) can be up to 30 s old on a revisited tab.
    staleTimes: { dynamic: 30 },
  },
  images: {
    // Exercise guide illustrations (free-exercise-db, public domain). Only this folder is allowed.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "raw.githubusercontent.com",
        pathname: "/yuhonas/free-exercise-db/main/exercises/**",
      },
    ],
  },
};

export default nextConfig;
