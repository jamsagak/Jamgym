/**
 * zod schemas of TNT's responses (contract: /api/integrations/jamgym/v1). The HTTP adapter
 * validates every 2xx body with these; a mismatch is a typed `invalid` error, never a
 * half-parsed object. Unknown extra fields are dropped.
 */
import { z } from "zod";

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

/** Error bodies: `{ error: "no_contact" }`, `{ error: "invalid_or_expired" }`. */
export const errorBody = z.object({ error: z.string() }).partial();
