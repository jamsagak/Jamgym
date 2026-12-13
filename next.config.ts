import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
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
