import { requestHost } from "./canonicalHost";

/**
 * Cookie-authenticated writes must come from the app itself (a page or its service worker):
 * refuse cross-site requests (Sec-Fetch-Site from browsers, and an Origin that is not this host).
 */
export function isSameOriginRequest(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === (requestHost(request.headers) ?? new URL(request.url).host.toLowerCase());
  } catch {
    return false;
  }
}
