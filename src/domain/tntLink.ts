/**
 * Input rules of the TNT account-linking form (member code + document → emailed code).
 * Pure, no DB. The document number is only validated here and forwarded to TNT by the
 * server; the app never stores or logs it.
 */

export const DOCUMENT_TYPES = ["dni", "ce", "passport"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  dni: "DNI",
  ce: "Carné de extranjería",
  passport: "Pasaporte",
};

/**
 * Member code as printed on the TNT card: letters, digits and dashes, case-insensitive.
 * Any length from 1: TNT canonicalises all-digit input itself (`7` finds `007`, the exact
 * form wins), so short numeric codes are sent as typed, never rejected or padded here.
 */
export function normalizeMemberCode(raw: string): string | null {
  const code = raw.trim().toUpperCase().replace(/\s+/g, "");
  return /^[A-Z0-9-]{1,24}$/.test(code) ? code : null;
}

/** Document number for TNT: DNI = 8 digits, CE = 6–12 alphanumerics, passport = 6–12 alphanumerics. */
export function normalizeDocumentNumber(type: DocumentType, raw: string): string | null {
  const value = raw.trim().toUpperCase().replace(/[\s.-]+/g, "");
  if (type === "dni") return /^\d{8}$/.test(value) ? value : null;
  return /^[A-Z0-9]{6,12}$/.test(value) ? value : null;
}

export function isDocumentType(value: unknown): value is DocumentType {
  return typeof value === "string" && (DOCUMENT_TYPES as readonly string[]).includes(value);
}

/** The 6-digit code TNT emails. */
export function normalizeOtp(raw: string): string | null {
  const otp = raw.replace(/\s+/g, "");
  return /^\d{6}$/.test(otp) ? otp : null;
}

/** How many wrong codes one challenge accepts before the person must ask for a new one. */
export const MAX_OTP_ATTEMPTS = 5;
/** Minutes an emailed code stays usable on our side (TNT has its own expiry too). */
export const CHALLENGE_TTL_MINUTES = 10;
