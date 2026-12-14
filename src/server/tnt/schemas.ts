/**
 * zod schemas of TNT's responses (contract: /api/integrations/jamgym/v1). The HTTP adapter
 * validates every 2xx body with these; a mismatch is a typed `invalid` error, never a
 * half-parsed object. Unknown extra fields are dropped.
 */
import { z } from "zod";
import { TNT_PHOTO_STATUSES } from "@/domain/tntPhoto";

const id = z.union([z.string().min(1), z.number().int()]).transform(String);
const text = z.string();
const nullableText = z.string().nullable().optional().transform((v) => v ?? null);
const dateText = z.string().min(1);

export const memberMatchResponse = z.object({
  member: z.object({
    id,
    code: text.min(1),
    firstName: text,
    lastInitial: text,
    status: text,
    homeGym: z.object({ id, name: text }),
  }),
});

const period = z.object({
  planName: text,
  status: text,
  startDate: dateText,
  endDate: dateText,
  accessScope: text,
  gymNames: z.array(text).default([]),
});

const instantOrNull = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)))
  .nullable()
  .optional()
  .transform((v) => v ?? null);

/**
 * Optional `photo` of the summary (newer TNT): the status only, never bytes, keys or URLs.
 * Absent on an older TNT; anything unexpected is dropped (undefined) instead of failing
 * the whole summary, so membership and the access QR never depend on it.
 */
const photoStatus = z
  .object({ status: z.enum(TNT_PHOTO_STATUSES), expiresAt: instantOrNull, graceUntil: instantOrNull })
  .nullable()
  .optional()
  .catch(undefined);

export const memberSummaryResponse = z.object({
  member: z.object({ id, code: text.min(1), displayName: text, status: text }),
  homeGym: z.object({ id, name: text, address: nullableText, district: nullableText }).nullable(),
  membership: z.object({
    // TNT decides app access (frozen counts as current); the app never computes it.
    isCurrent: z.boolean(),
    blockReason: text.min(1),
    current: period.nullable(),
    scheduled: period.nullable(),
  }),
  freeze: z
    .object({
      active: z.boolean(),
      startsOn: z.string().nullable().optional().transform((v) => v ?? null),
      resumeOn: z.string().nullable().optional().transform((v) => v ?? null),
      daysLeftThisMembership: z.number().int().nullable().optional().transform((v) => v ?? null),
    })
    .nullable(),
  access: z.object({ qrPayload: text.min(1), qrFormat: z.literal("text") }),
  photo: photoStatus,
});

export const linkChallengeResponse = z.object({
  challengeId: text.min(1),
  channel: z.literal("email"),
  maskedDestination: text,
  expiresAt: z.string().optional(),
});

export const linkVerifyResponse = z.object({ memberId: id });

export const staffResponse = z.object({
  staff: z.object({
    id,
    role: text,
    active: z.boolean(),
    gymIds: z.array(id).default([]),
    external: z.boolean().default(false),
    displayName: text,
  }),
});

export const trainerLookupResponse = z.object({
  member: z.object({
    id,
    code: text.min(1),
    displayName: text,
    homeGymName: nullableText,
    membershipActive: z.boolean(),
    /** Active venues the current membership may enter (frozen included), sorted; [] without one. */
    accessGymNames: z.array(text),
  }),
});

/** Longest denial reason shown to a member; anything longer is not a short sentence and is dropped. */
export const MAX_ACCESS_REASON_LENGTH = 160;

/**
 * GET members/:id/access-events/latest. The event is the only data kept: anything else in
 * the body is dropped. `reason` is kept only for denials and only as a short sentence
 * (granted events, blank or overlong reasons become null).
 */
export const latestAccessEventResponse = z.object({
  event: z
    .object({
      id: text.min(1).max(200),
      occurredAt: z.iso.datetime({ offset: true }),
      outcome: z.enum(["granted", "denied"]),
      reason: nullableText,
      gymName: nullableText,
    })
    .nullable()
    .transform((event) => {
      if (!event) return null;
      const reason = event.reason?.trim() ?? "";
      const gymName = event.gymName?.trim() ?? "";
      return {
        id: event.id,
        occurredAt: event.occurredAt,
        outcome: event.outcome,
        reason: event.outcome === "denied" && reason && reason.length <= MAX_ACCESS_REASON_LENGTH ? reason : null,
        gymName: gymName || null,
      };
    }),
});

/**
 * GET members/:id/visits: distinct calendar dates only. Returned sorted and de-duplicated
 * whatever TNT sent; anything that is not a list of YYYY-MM-DD dates is `invalid`. The cap is
 * far above the route's 401 days, so a runaway answer is rejected instead of stored.
 */
export const memberVisitsResponse = z.object({
  visits: z
    .array(z.iso.date())
    .max(1000)
    .transform((dates) => [...new Set(dates)].sort()),
});

/** The photo route's "no photo" body: exactly `{"error":"photo_not_found"}`. */
export function isPhotoNotFound(json: unknown): boolean {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return false;
  const keys = Object.keys(json);
  return keys.length === 1 && keys[0] === "error" && (json as { error: unknown }).error === "photo_not_found";
}

/** Error bodies:`{ error: "no_contact" }`, `{ error: "invalid_or_expired" }`. */
export const errorBody = z.object({ error: z.string() }).partial();
