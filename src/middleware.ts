import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextMiddleware, type NextRequest } from "next/server";
import { authConfig } from "@/auth.config";
import { isAuthEnabled, isPublicPath } from "@/lib/auth";
import { canonicalRedirectUrl, requestHost } from "@/lib/canonicalHost";

const { auth } = NextAuth(authConfig);

/**
 * Requires a session (Auth.js JWT cookie) for every page and API route when auth is
 * configured. Invitation/revocation is re-checked server-side (requireUser), because
 * the middleware cannot reach the database.
 */
const withSession = auth((request) => {
  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname) || request.auth?.user) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}) as unknown as NextMiddleware;

export default function middleware(request: NextRequest, event: NextFetchEvent) {
  // One public origin: other public hosts (the old Easypanel URL) move to it, path and query kept.
  const canonical = canonicalRedirectUrl(requestHost(request.headers), request.nextUrl.pathname + request.nextUrl.search);
  if (canonical) return NextResponse.redirect(canonical, 308);

  // No auth configured (local development): nothing to check, and no secret to decode with.
  if (!isAuthEnabled()) return NextResponse.next();
  return withSession(request, event);
}

export const config = {
  // PWA and brand assets stay public: manifest, service worker, icons, logos.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|sw.js|icons/|brand/).*)"],
};
