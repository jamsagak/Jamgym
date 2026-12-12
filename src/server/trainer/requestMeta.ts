/** IP and user agent of the current request, for the trainer audit log (from headers, never client input). */
import { headers } from "next/headers";
import type { AuditMeta } from "./scope";

/**
 * The client IP as seen by our reverse proxy (Easypanel / Traefik). `X-Real-IP` is set
 * (overwritten) by the proxy, so it is preferred. Otherwise the RIGHTMOST
 * `X-Forwarded-For` entry is used: the proxy appends the peer it saw, while anything to
 * its left came from the client and can be forged.
 */
export function clientIpFromHeaders(h: Pick<Headers, "get">): string | null {
  const real = h.get("x-real-ip")?.trim();
  if (real) return real;
  const hops = (h.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops.at(-1) ?? null;
}

export async function requestMeta(): Promise<AuditMeta> {
  const h = await headers();
  return { ip: clientIpFromHeaders(h), userAgent: h.get("user-agent") };
}
