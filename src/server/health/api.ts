/**
 * Minimal Google Health API v4 client (https://developers.google.com/health/reference/rest).
 * Reads with `dataPoints:reconcile` (one de-duplicated stream across sources, as the docs
 * recommend for sessions) and `dataPoints:dailyRollUp` (daily totals). Follows
 * `nextPageToken`, retries 429/503/504 with exponential backoff (honouring Retry-After)
 * and refreshes the access token once on 401.
 */
import type { GhDailyRollupDataPoint, GhReconciledDataPoint } from "@/domain/health";
import { toCivilDateTime } from "@/domain/health";
import { addDays } from "@/domain/dates";
import { HEALTH_API_BASE } from "./config";
import { HealthAuthError, type FetchFn } from "./oauth";

export interface AccessTokenProvider {
  /** A valid access token; `force` refreshes even if the current one looks valid. */
  get(force?: boolean): Promise<string>;
}

export class HealthApiError extends Error {
  constructor(
    readonly status: number,
    /** google.rpc status, e.g. PERMISSION_DENIED, FAILED_PRECONDITION. */
    readonly code: string,
    /** ErrorInfo reason, e.g. ACCOUNT_NOT_LINKED. */
    readonly reason: string | null,
    message: string,
  ) {
    super(message);
    this.name = "HealthApiError";
  }
}

const RETRYABLE = new Set([429, 500, 503, 504]);
const MAX_ATTEMPTS = 4;
/** Safety net against a server that never stops paginating. */
const MAX_PAGES = 200;

export interface HealthApiOptions {
  fetch?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  /** Base backoff in ms (doubles per retry, plus jitter). */
  backoffMs?: number;
}

/** Data type ids as used in URL paths (kebab-case). */
export type PathDataType = "exercise" | "sleep" | "daily-resting-heart-rate" | "weight" | "steps" | "active-minutes";

export class GoogleHealthApi {
  private readonly fetchFn: FetchFn;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly backoffMs: number;
  /** Requests made (for tests and logs). */
  requests = 0;

  constructor(
    private readonly tokens: AccessTokenProvider,
    options: HealthApiOptions = {},
  ) {
    this.fetchFn = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.backoffMs = options.backoffMs ?? 500;
  }

  private async request<T>(url: string, init: { method: "GET" | "POST"; body?: unknown }): Promise<T> {
    let refreshed = false;
    for (let attempt = 1; ; attempt += 1) {
      const token = await this.tokens.get(false);
      this.requests += 1;
      const response = await this.fetchFn(url, {
        method: init.method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
      });
      if (response.ok) return (await response.json()) as T;

      if (response.status === 401) {
        if (refreshed) throw new HealthAuthError();
        refreshed = true;
        await this.tokens.get(true);
        continue;
      }
      if (RETRYABLE.has(response.status) && attempt < MAX_ATTEMPTS) {
        const retryAfter = Number(response.headers.get("retry-after"));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : this.backoffMs * 2 ** (attempt - 1);
        await this.sleep(Math.min(wait + Math.floor(Math.random() * 100), 30_000));
        continue;
      }
      const body = (await response.json().catch(() => ({}))) as {
        error?: { message?: string; status?: string; details?: { reason?: string }[] };
      };
      const reason = body.error?.details?.find((d) => d.reason)?.reason ?? null;
      throw new HealthApiError(response.status, body.error?.status ?? String(response.status), reason, body.error?.message ?? response.statusText);
    }
  }

  /** All pages of `dataPoints:reconcile` for a filter (AIP-160, e.g. `exercise.interval.civil_start_time >= "2026-03-01"`). */
  async reconcile(dataType: PathDataType, filter: string, pageSize?: number): Promise<GhReconciledDataPoint[]> {
    const out: GhReconciledDataPoint[] = [];
    let pageToken = "";
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const params = new URLSearchParams({ filter });
      if (pageSize) params.set("pageSize", String(pageSize));
      if (pageToken) params.set("pageToken", pageToken);
      const res = await this.request<{ dataPoints?: GhReconciledDataPoint[]; nextPageToken?: string }>(
        `${HEALTH_API_BASE}/users/me/dataTypes/${dataType}/dataPoints:reconcile?${params.toString()}`,
        { method: "GET" },
      );
      out.push(...(res.dataPoints ?? []));
      pageToken = res.nextPageToken ?? "";
      if (!pageToken) break;
    }
    return out;
  }

  /**
   * Daily totals for [start, end] (inclusive local dates). The range is split in chunks of
   * `maxRangeDays` (14 for active-minutes and heart-rate, 90 for the rest) and each chunk
   * follows its page tokens (the other request fields must stay identical).
   */
  async dailyRollUp(
    dataType: PathDataType,
    start: string,
    end: string,
    limits: { maxRangeDays: number; pageSize: number },
  ): Promise<GhDailyRollupDataPoint[]> {
    const out: GhDailyRollupDataPoint[] = [];
    for (let chunkStart = start; chunkStart <= end; chunkStart = addDays(chunkStart, limits.maxRangeDays)) {
      const chunkEndExclusive = [addDays(chunkStart, limits.maxRangeDays), addDays(end, 1)].sort()[0]!;
      let pageToken = "";
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res = await this.request<{ rollupDataPoints?: GhDailyRollupDataPoint[]; nextPageToken?: string }>(
          `${HEALTH_API_BASE}/users/me/dataTypes/${dataType}/dataPoints:dailyRollUp`,
          {
            method: "POST",
            body: {
              range: { start: toCivilDateTime(chunkStart), end: toCivilDateTime(chunkEndExclusive) },
              windowSizeDays: 1,
              pageSize: limits.pageSize,
              ...(pageToken ? { pageToken } : {}),
            },
          },
        );
        out.push(...(res.rollupDataPoints ?? []));
        pageToken = res.nextPageToken ?? "";
        if (!pageToken) break;
      }
    }
    return out;
  }

  /** `GET users/me/identity`: fails with FAILED_PRECONDITION / ACCOUNT_NOT_LINKED when the Google account has no Google Health profile. */
  async identity(): Promise<{ healthUserId?: string }> {
    return this.request(`${HEALTH_API_BASE}/users/me/identity`, { method: "GET" });
  }
}
