/**
 * Canonical domain redirect (edge-safe, pure). The app has one public origin (APP_URL,
 * else AUTH_URL); any other public host (e.g. the old Easypanel URL) is sent there with a
 * 308, keeping the path and query.
 *
 * Not redirected:
 * - local and internal hosts: localhost, *.localhost, IP literals and dotless names
 *   (container hostnames, health checks), so development and probes keep working;
 * - nothing at all when no valid canonical URL is configured.
 *
 * /api/auth/* is redirected like everything else on purpose: Auth.js builds its OAuth
 * callback from AUTH_URL and keys the state/PKCE cookies to the host where sign-in
 * started, so a sign-in begun on the old host cannot finish there anyway. Redirecting
 * sends the user to the canonical login instead of leaving them on a dead origin.
 */

type Env = Record<string, string | undefined>;

/** Origin of the canonical URL (APP_URL, else AUTH_URL), or null when none is valid. */
export function canonicalOrigin(env: Env = process.env): URL | null {
  for (const value of [env.APP_URL, env.AUTH_URL]) {
    if (!value?.trim()) continue;
    try {
      const url = new URL(value.trim());
      if (url.protocol === "http:" || url.protocol === "https:") return new URL(url.origin);
    } catch {
      // ignore malformed values
    }
  }
  return null;
}

/** Host the client asked for: X-Forwarded-Host (behind the proxy), else Host. Lowercase, no trailing dot. */
export function requestHost(headers: Headers): string | null {
  const raw = headers.get("x-forwarded-host")?.split(",")[0]?.trim() || headers.get("host")?.trim();
  return raw ? raw.toLowerCase().replace(/\.$/, "") : null;
}

const hostname = (host: string): string => (host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0]!);

/** True for hosts that are never public: localhost, IP literals, dotless internal names. */
export function isLocalOrInternalHost(host: string): boolean {
  const name = hostname(host);
  if (name === "localhost" || name.endsWith(".localhost")) return true;
  if (name.startsWith("[")) return true; // IPv6 literal
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(name)) return true; // IPv4 literal (127.0.0.1, 0.0.0.0, 10.x…)
  return !name.includes(".");
}

/**
 * Where to redirect this request, or null to serve it. `pathAndQuery` is the original
 * path plus search string (e.g. "/rutina?dia=2").
 */
export function canonicalRedirectUrl(host: string | null, pathAndQuery: string, env: Env = process.env): string | null {
  const canonical = canonicalOrigin(env);
  if (!canonical || !host) return null;
  if (isLocalOrInternalHost(host)) return null;
  if (host === canonical.host) return null;
  // Concatenate instead of resolving: a crafted path such as "//evil.example" stays a path
  // on the canonical origin instead of becoming a protocol-relative URL.
  const target = new URL(`${canonical.origin}${pathAndQuery.startsWith("/") ? pathAndQuery : `/${pathAndQuery}`}`);
  return target.origin === canonical.origin ? target.toString() : null;
}
