/**
 * TntGateway: the port through which the app talks to TNT (the gym's member system).
 * Services depend on this interface only; adapters: HttpTntGateway (production),
 * DevFakeTntGateway (local development only) and test doubles.
 *
 * Server-only: adapters hold the integration secret, so nothing here may be imported
 * from a client component.
 */
import type { TntMembershipSnapshot } from "@/domain/tntMembership";
import { IMAGE_TYPES, type ImageType } from "@/domain/imageType";
import type { DocumentType } from "@/domain/tntLink";

/** A member found by email (contract: POST members/resolve-email). */
export interface TntMemberMatch {
  id: string;
  code: string;
  firstName: string;
  lastInitial: string;
  status: string;
  homeGym: { id: string; name: string };
}

/** Member summary (contract: GET members/:id/summary), including the access QR payload. */
export interface TntMemberSummary extends TntMembershipSnapshot {
  membership: TntMembershipSnapshot["membership"] & { isCurrent: boolean; blockReason: string };
  access: { qrPayload: string; qrFormat: "text" };
}

export interface TntLinkChallenge {
  challengeId: string;
  channel: "email";
  maskedDestination: string;
  /** TNT's expiry of the emailed code (ISO), when it sent one. */
  expiresAt?: string;
}

export interface TntStaff {
  id: string;
  role: string;
  active: boolean;
  gymIds: string[];
  external: boolean;
  displayName: string;
}

export interface TntTrainerMemberLookup {
  id: string;
  code: string;
  displayName: string;
  homeGymName: string | null;
  membershipActive: boolean;
  /** Sedes the member's current membership may enter (TNT's plan access); [] without one. */
  accessGymNames: string[];
}

/**
 * The member's latest door / check-in event (contract: GET members/:id/access-events/latest):
 * the single most recent one of the last 12 hours. `id` is opaque, stable and unique across
 * event sources. `reason` is a member-facing Spanish sentence, only for denials.
 * Never logged, stored, or given to the coach, friends or notifications.
 */
export interface TntAccessEvent {
  id: string;
  /** ISO-8601 with offset (TNT's clock; never compared with the device clock). */
  occurredAt: string;
  outcome: "granted" | "denied";
  reason: string | null;
  gymName: string | null;
}

/**
 * The member's own TNT photo (contract: GET members/:id/photo). Identity data: only the
 * member may see it. It is streamed to that member and never stored, cached publicly,
 * logged, or shown to friends, trainers or the coach.
 */
export type TntMemberPhoto =
  | { kind: "photo"; bytes: Uint8Array; contentType: TntPhotoContentType; etag: string | null }
  /** TNT answered 304 to the caller's If-None-Match. */
  | { kind: "not_modified"; etag: string | null }
  /** `{"error":"photo_not_found"}`: the member has no usable photo. */
  | { kind: "none" }
  /** This TNT does not have the photo route yet (older deploy). */
  | { kind: "unsupported" };

export const TNT_PHOTO_CONTENT_TYPES = IMAGE_TYPES;
export type TntPhotoContentType = ImageType;
/** TNT's upload cap: a larger body is not a contract answer. */
export const TNT_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/** `supported: false`: this TNT does not have the access-events route yet (older deploy). */
export type TntLatestAccessEvent = { supported: false } | { supported: true; event: TntAccessEvent | null };

/**
 * The member's gym visits (contract: GET members/:id/visits?from=YYYY-MM-DD): the distinct
 * calendar dates (America/Lima) with at least one GRANTED entry, from `from` to today,
 * ascending. Dates only: no times, doors or QR payloads. `supported: false`: this TNT does
 * not have the route yet (older deploy).
 */
export type TntMemberVisits = { supported: false } | { supported: true; visits: string[] };

/** TNT's default and earliest `from` of the visits route: today minus this many days. */
export const TNT_VISITS_MAX_DAYS = 400;

/**
 * Typed failures. `disabled`: integration not configured; `unavailable`: network error,
 * timeout, 5xx, rejected secret, open circuit or a 404 without the contract's error
 * body; `not_found`: 404 with `{"error":"not_found"}` (also TNT's generic
 * "no match"); `rate_limited`: 429; `invalid`: unexpected response shape or a 4xx we do
 * not model; `forbidden`: 403 (trainer outside their scope); `no_contact`: the member has
 * no email on file; `otp_invalid`: wrong or expired code;
 * `unsupported`: an optional route this TNT does not have yet (a 404 without the
 * contract's body on such a route; TNT is up, so it never counts against the breaker).
 */
export type TntErrorKind =
  | "disabled"
  | "unavailable"
  | "not_found"
  | "rate_limited"
  | "invalid"
  | "forbidden"
  | "no_contact"
  | "otp_invalid"
  | "unsupported";

export class TntError extends Error {
  constructor(
    readonly kind: TntErrorKind,
    /** Operation name for logs (never request bodies, ids or secrets). */
    readonly operation: string,
    readonly status?: number,
  ) {
    super(`TNT ${operation}: ${kind}${status ? ` (HTTP ${status})` : ""}`);
    this.name = "TntError";
  }
}

/**
 * Duck-typed on purpose: Next.js may load this module more than once (one copy per
 * bundle layer) while the gateway instance is shared through globalThis, so
 * `instanceof TntError` can be false for a real TntError.
 */
export const isTntError = (error: unknown, kind?: TntErrorKind): error is TntError =>
  typeof error === "object" &&
  error !== null &&
  (error as { name?: unknown }).name === "TntError" &&
  typeof (error as { kind?: unknown }).kind === "string" &&
  (kind === undefined || (error as TntError).kind === kind);

export interface TntGateway {
  /** Which adapter this is (shown nowhere to members; used for logs and the dev banner). */
  readonly kind: "http" | "dev-fake" | "disabled" | "test";
  resolveMemberByEmail(email: string): Promise<TntMemberMatch>;
  getMemberSummary(memberId: string): Promise<TntMemberSummary>;
  /** The document number goes only in this request body; callers never keep it. */
  requestLinkChallenge(input: { code: string; documentType: DocumentType; documentNumber: string }): Promise<TntLinkChallenge>;
  verifyLinkChallenge(input: { challengeId: string; otp: string }): Promise<{ memberId: string }>;
  /**
   * Email sign-in (contract: POST auth/email-challenge). Anti-enumeration: TNT answers the
   * same for members and non-members (a non-member's challenge never verifies), and the
   * code is verified with verifyLinkChallenge. A TNT without the route → `unsupported`.
   */
  emailLoginChallenge(email: string): Promise<TntLinkChallenge>;
  resolveStaffByEmail(email: string): Promise<TntStaff>;
  trainerMemberLookup(input: { staffId: string; code: string }): Promise<TntTrainerMemberLookup>;
  /** Unknown member → `not_found`; a TNT without the route → `{ supported: false }`. */
  latestAccessEvent(memberId: string): Promise<TntLatestAccessEvent>;
  /**
   * The member's current photo bytes. Unknown member → `not_found`; no photo → `none`;
   * a TNT without the route → `unsupported`. `ifNoneMatch` is passed through (→ `not_modified`).
   */
  memberPhoto(memberId: string, options?: { ifNoneMatch?: string | null }): Promise<TntMemberPhoto>;
  /**
   * Visit dates since `from` (YYYY-MM-DD; TNT clamps it to today minus TNT_VISITS_MAX_DAYS).
   * Unknown member → `not_found`; a TNT without the route → `{ supported: false }`.
   */
  getMemberVisits(memberId: string, from?: string): Promise<TntMemberVisits>;
}

/** Adapter used when TNT_API_URL / JAMGYM_INTEGRATION_SECRET are not set: every call is `disabled`. */
export class DisabledTntGateway implements TntGateway {
  readonly kind = "disabled" as const;
  resolveMemberByEmail(): Promise<TntMemberMatch> {
    return Promise.reject(new TntError("disabled", "members/resolve-email"));
  }
  getMemberSummary(): Promise<TntMemberSummary> {
    return Promise.reject(new TntError("disabled", "members/summary"));
  }
  requestLinkChallenge(): Promise<TntLinkChallenge> {
    return Promise.reject(new TntError("disabled", "link/challenge"));
  }
  verifyLinkChallenge(): Promise<{ memberId: string }> {
    return Promise.reject(new TntError("disabled", "link/verify"));
  }
  emailLoginChallenge(): Promise<TntLinkChallenge> {
    return Promise.reject(new TntError("disabled", "auth/email-challenge"));
  }
  resolveStaffByEmail(): Promise<TntStaff> {
    return Promise.reject(new TntError("disabled", "staff/resolve-email"));
  }
  trainerMemberLookup(): Promise<TntTrainerMemberLookup> {
    return Promise.reject(new TntError("disabled", "trainer/member-lookup"));
  }
  latestAccessEvent(): Promise<TntLatestAccessEvent> {
    return Promise.reject(new TntError("disabled", "access-events/latest"));
  }
  memberPhoto(): Promise<TntMemberPhoto> {
    return Promise.reject(new TntError("disabled", "members/photo"));
  }
  getMemberVisits(): Promise<TntMemberVisits> {
    return Promise.reject(new TntError("disabled", "members/visits"));
  }
}
