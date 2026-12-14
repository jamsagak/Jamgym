import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextMiddleware, type NextRequest } from "next/server";
import { authConfig } from "@/auth.config";
import { isAuthMisconfigured, isOpenAccessMode, isPublicPath } from "@/lib/auth";
import { authUnavailableResponse } from "@/lib/authUnavailable";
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

  // No auth configured outside development (lost env vars): fail closed, never as the owner.
  if (isAuthMisconfigured()) return authUnavailableResponse(request.nextUrl.pathname);
  // No auth configured in local development: nothing to check, and no secret to decode with.
  if (isOpenAccessMode()) return NextResponse.next();
  return withSession(request, event);
}

export const config = {
  // PWA and brand assets stay public: manifest, service worker, icons, logos. So do
  // robots.txt and /.well-known/* (app-link / TWA verification needs them without a session).
  // api/admin/exercise-media (admin demo uploads, videos up to 100 MB) is left out because Next 15
  // clones every body the middleware sees and cuts that copy at 10 MB (middlewareClientMaxBodySize),
  // which would truncate the upload; that route checks the session, the gate and the admin role itself.
  // Only that exact path is excluded (`/?$`): any other route under or next to it keeps the middleware.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|sw.js|robots.txt|\\.well-known/|icons/|brand/|api/admin/exercise-media/?$).*)"],
};
