/**
 * HTTP adapter of the TntGateway port (contract: `${TNT_API_URL}/api/integrations/jamgym/v1`,
 * header `x-tnt-jamgym-secret`). TNT_API_URL is the bare host; TNT mounts the routes under
 * `/api`, which this adapter adds (a TNT_API_URL that already ends in `/api` is accepted). Every call: 4 s timeout; idempotent GETs are retried
 * once on network errors / timeouts / 5xx; a circuit breaker fails fast while TNT is
 * down; every 2xx body is validated with zod; failures become typed TntErrors.
 *
 * Logs carry the operation name and the error kind only: never request or response
 * bodies, member ids, emails, document numbers, QR payloads, access events or the secret.
 */
import type { z } from "zod";
import type { DocumentType } from "@/domain/tntLink";
import { createCircuitBreaker, type CircuitBreaker } from "./circuitBreaker";
import {
  isTntError,
  TntError,
  type TntErrorKind,
  type TntGateway,
  type TntLatestAccessEvent,
  type TntLinkChallenge,
  type TntMemberMatch,
  type TntMemberSummary,
  type TntStaff,
  type TntTrainerMemberLookup,
} from "./port";
import {
  errorBody,
  latestAccessEventResponse,
  linkChallengeResponse,
  linkVerifyResponse,
  memberMatchResponse,
  memberSummaryResponse,
  staffResponse,
  trainerLookupResponse,
} from "./schemas";

/** TNT's base path (docs/integrations/jamgym.md: `https://<tnt-api host>/api/integrations/jamgym/v1`). */
export const TNT_BASE_PATH = "/api/integrations/jamgym/v1";
export const TNT_SECRET_HEADER = "x-tnt-jamgym-secret";

export interface HttpTntGatewayOptions {
  baseUrl: string;
  secret: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Pause before the single GET retry. */
  retryDelayMs?: number;
  breaker?: CircuitBreaker;
  log?: (message: string) => void;
}

type Method = "GET" | "POST";

interface CallOptions {
  /**
   * The route is newer than some TNT deploys: a 404 without the contract's body means
   * "this TNT does not have it" (`unsupported`), not TNT being down.
   */
  optionalRoute?: boolean;
}

export class HttpTntGateway implements TntGateway {
  readonly kind = "http" as const;
  private readonly baseUrl: string;
  private readonly secret: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  readonly breaker: CircuitBreaker;
  private readonly log: (message: string) => void;

  constructor(options: HttpTntGatewayOptions) {
    this.baseUrl = tntBaseUrl(options.baseUrl);
    this.secret = options.secret;
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 4000;
    this.retryDelayMs = options.retryDelayMs ?? 150;
    this.breaker = options.breaker ?? createCircuitBreaker();
    this.log = options.log ?? ((message) => console.warn(message));
  }

  async resolveMemberByEmail(email: string): Promise<TntMemberMatch> {
    const body = await this.call("members/resolve-email", "POST", "members/resolve-email", { email }, memberMatchResponse);
    return body.member;
  }

  getMemberSummary(memberId: string): Promise<TntMemberSummary> {
    return this.call("members/summary", "GET", `members/${encodeURIComponent(memberId)}/summary`, undefined, memberSummaryResponse);
  }

  requestLinkChallenge(input: { code: string; documentType: DocumentType; documentNumber: string }): Promise<TntLinkChallenge> {
    return this.call("link/challenge", "POST", "link/challenge", input, linkChallengeResponse);
  }

  verifyLinkChallenge(input: { challengeId: string; otp: string }): Promise<{ memberId: string }> {
    return this.call("link/verify", "POST", "link/verify", input, linkVerifyResponse);
  }

  async resolveStaffByEmail(email: string): Promise<TntStaff> {
    const body = await this.call("staff/resolve-email", "POST", "staff/resolve-email", { email }, staffResponse);
    return body.staff;
  }

  async trainerMemberLookup(input: { staffId: string; code: string }): Promise<TntTrainerMemberLookup> {
    const body = await this.call("trainer/member-lookup", "POST", "trainer/member-lookup", input, trainerLookupResponse);
    return body.member;
  }

  async latestAccessEvent(memberId: string): Promise<TntLatestAccessEvent> {
    try {
      const body = await this.call(
        "access-events/latest",
        "GET",
        `members/${encodeURIComponent(memberId)}/access-events/latest`,
        undefined,
        latestAccessEventResponse,
        { optionalRoute: true },
      );
      return { supported: true, event: body.event };
    } catch (error) {
      if (isTntError(error, "unsupported")) return { supported: false };
      throw error;
    }
  }

  // -------------------------------------------------------------------------

  private async call<S extends z.ZodType>(
    operation: string,
    method: Method,
    path: string,
    body: unknown,
    schema: S,
    options: CallOptions = {},
  ): Promise<z.output<S>> {
    if (!this.breaker.canRequest()) throw new TntError("unavailable", operation);
    // Only idempotent reads are retried: a repeated POST could send a second email code.
    const attempts = method === "GET" ? 2 : 1;
    let lastError: TntError = new TntError("unavailable", operation);
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      if (attempt > 1) {
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
        if (!this.breaker.canRequest()) break;
      }
      try {
        const result = await this.once(operation, method, path, body, schema, options);
        this.breaker.recordSuccess();
        return result;
      } catch (error) {
        const tntError = isTntError(error) ? error : new TntError("unavailable", operation);
        if (tntError.kind !== "unavailable") {
          // TNT answered: it is up, whatever the answer.
          this.breaker.recordSuccess();
          if (tntError.kind === "invalid") this.log(`[tnt] ${operation}: unexpected response${tntError.status ? ` (HTTP ${tntError.status})` : ""}`);
          throw tntError;
        }
        this.breaker.recordFailure();
        lastError = tntError;
      }
    }
    this.log(`[tnt] ${operation}: unavailable${lastError.status ? ` (HTTP ${lastError.status})` : ""}`);
    throw lastError;
  }

  private async once<S extends z.ZodType>(
    operation: string,
    method: Method,
    path: string,
    body: unknown,
    schema: S,
    options: CallOptions,
  ): Promise<z.output<S>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    let raw: string;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/${path}`, {
        method,
        headers: {
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          [TNT_SECRET_HEADER]: this.secret,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
      });
      raw = await response.text();
    } catch {
      // Network error or timeout (abort). The cause is not logged: it may echo the URL.
      throw new TntError("unavailable", operation);
    } finally {
      clearTimeout(timer);
    }

    let json: unknown = null;
    try {
      json = raw ? JSON.parse(raw) : null;
    } catch {
      json = null;
    }

    const code = errorBody.safeParse(json).data?.error;
    if (code === "no_contact") throw new TntError("no_contact", operation, response.status);
    if (code === "invalid_or_expired") throw new TntError("otp_invalid", operation, response.status);
    // Only the contract's 404 (body exactly {"error":"not_found"}) means "no such member/staff".
    // Any other 404 (wrong base URL, routes not deployed yet, a proxy page, a different body)
    // must not revoke roles, wipe caches or block members: treat it as TNT being unreachable.
    // On an optional route it is an older TNT without that route: `unsupported` (TNT is up).
    if (response.status === 404) {
      const kind = isContractNotFound(json) ? "not_found" : options.optionalRoute ? "unsupported" : "unavailable";
      throw new TntError(kind, operation, 404);
    }

    if (!response.ok) throw new TntError(kindForStatus(response.status), operation, response.status);

    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new TntError("invalid", operation, response.status);
    return parsed.data;
  }
}

/**
 * Full contract base URL from TNT_API_URL (the bare host, e.g. `http://tnt-api:3000`).
 * A value that already ends in `/api` is accepted too, so `/api` is never doubled.
 */
export function tntBaseUrl(apiUrl: string): string {
  const host = apiUrl.trim().replace(/\/+$/, "").replace(/\/api$/i, "");
  return host + TNT_BASE_PATH;
}

/** The contract's 404 body: exactly `{"error":"not_found"}`, nothing more. */
export function isContractNotFound(json: unknown): boolean {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return false;
  const keys = Object.keys(json);
  return keys.length === 1 && keys[0] === "error" && (json as { error: unknown }).error === "not_found";
}

function kindForStatus(status: number): TntErrorKind {
  if (status === 429) return "rate_limited";
  if (status === 403) return "forbidden";
  // A rejected secret is a configuration problem on our side: treat TNT as unavailable.
  if (status === 401) return "unavailable";
  if (status >= 500) return "unavailable";
  return "invalid";
}
