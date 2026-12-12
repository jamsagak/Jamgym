import { describe, expect, it } from "vitest";
import { hasCoachEntitlement, parseCoachAccess } from "./coachEntitlement";
import { normalizeDocumentNumber, normalizeMemberCode, normalizeOtp } from "./tntLink";
import {
  accessScopeLabel,
  daysLeftLabel,
  daysUntil,
  formatTntDate,
  freezeDaysLabel,
  freezeLabel,
  isSnapshotFresh,
  membershipStatusLabel,
} from "./tntMembership";
import {
  accessGymsLabel,
  entryTodayChip,
  relationshipIsFresh,
  staffGrantsTrainer,
  templateVisibleTo,
  trainerRoleState,
  trainerScopeDecision,
  withinOfflineGrace,
} from "./trainerAccess";

describe("membership labels (TNT's status, translated only)", () => {
  it("known statuses get friendly Spanish labels and tones", () => {
    expect(membershipStatusLabel("active")).toEqual({ label: "Activa", tone: "success" });
    expect(membershipStatusLabel("FROZEN")).toEqual({ label: "Congelada", tone: "warning" });
    expect(membershipStatusLabel("expired")).toEqual({ label: "Vencida", tone: "danger" });
  });
  it("unknown statuses are shown as TNT sent them, never reinterpreted", () => {
    expect(membershipStatusLabel("en_revision")).toEqual({ label: "En revision", tone: "neutral" });
    expect(membershipStatusLabel("")).toEqual({ label: "Sin estado", tone: "neutral" });
  });
  it("access scope, dates, days left and freeze lines", () => {
    expect(accessScopeLabel("all_gyms")).toBe("Todas las sedes");
    expect(accessScopeLabel("custom_scope")).toBe("Custom scope");
    expect(formatTntDate("2027-02-28")).toBe("28 feb 2027");
    expect(formatTntDate("2027-02-28T10:00:00Z")).toBe("28 feb 2027");
    expect(daysUntil("2026-12-15", "2026-12-12")).toBe(3);
    expect(daysUntil("2026-12-12", "2026-12-12")).toBe(0);
    expect(daysUntil("2026-12-01", "2026-12-12")).toBeNull();
    expect(daysLeftLabel(0)).toBe("Último día");
    expect(daysLeftLabel(1)).toBe("Queda 1 día");
    expect(daysLeftLabel(30)).toBe("Quedan 30 días");
    expect(freezeLabel({ active: true, startsOn: "2026-12-01", resumeOn: "2026-12-20", daysLeftThisMembership: 5 })).toBe(
      "Congelada hasta el 20 dic 2026",
    );
    expect(freezeLabel({ active: false, startsOn: null, resumeOn: null, daysLeftThisMembership: 10 })).toBeNull();
    expect(freezeDaysLabel({ active: false, startsOn: null, resumeOn: null, daysLeftThisMembership: 10 })).toBe(
      "Te quedan 10 días de congelamiento",
    );
  });
  it("snapshot freshness (TTL minutes)", () => {
    const now = new Date("2026-12-12T10:00:00Z");
    expect(isSnapshotFresh(new Date("2026-12-12T09:50:00Z"), now)).toBe(true);
    expect(isSnapshotFresh(new Date("2026-12-12T09:40:00Z"), now)).toBe(false);
  });
});

describe("linking form rules", () => {
  it("normalizes codes, documents and OTPs", () => {
    expect(normalizeMemberCode(" tnt 0123 ")).toBe("TNT0123");
    expect(normalizeMemberCode("")).toBeNull();
    expect(normalizeMemberCode("   ")).toBeNull();
    expect(normalizeMemberCode("TNT/01")).toBeNull();
    expect(normalizeMemberCode("A".repeat(25))).toBeNull();
    // Short numeric codes go to TNT as typed: TNT retries `7` as `007` (the exact form wins).
    expect(normalizeMemberCode("7")).toBe("7");
    expect(normalizeMemberCode(" 07 ")).toBe("07");
    expect(normalizeMemberCode("007")).toBe("007");
    expect(normalizeDocumentNumber("dni", "40.404.040")).toBe("40404040");
    expect(normalizeDocumentNumber("dni", "4040404")).toBeNull();
    expect(normalizeDocumentNumber("passport", "ab123456")).toBe("AB123456");
    expect(normalizeOtp("123 456")).toBe("123456");
    expect(normalizeOtp("12345")).toBeNull();
  });
});

describe("coach entitlement", () => {
  it("enabled for everyone today; disabled only by an admin; admins always", () => {
    // Off by default: the legacy "enabled" default and the unbilled "plan" grant nothing.
    expect(hasCoachEntitlement({ coachAccess: "enabled", isAdmin: false })).toBe(false);
    expect(hasCoachEntitlement({ coachAccess: "plan", isAdmin: false })).toBe(false);
    expect(hasCoachEntitlement({ coachAccess: "granted", isAdmin: false })).toBe(true);
    expect(hasCoachEntitlement({ coachAccess: "enabled", isAdmin: true })).toBe(true);
    expect(hasCoachEntitlement({ coachAccess: "disabled", isAdmin: false })).toBe(false);
    expect(hasCoachEntitlement({ coachAccess: "disabled", isAdmin: true })).toBe(true);
    expect(parseCoachAccess("weird")).toBe("enabled");
  });
});

describe("trainer rules", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

  it("role state: active, needs re-verification after 24 h, revoked; manual grants do not expire", () => {
    expect(trainerRoleState(null, now)).toBe("none");
    expect(trainerRoleState({ source: "tnt", verifiedAt: hoursAgo(2), revokedAt: null }, now)).toBe("active");
    expect(trainerRoleState({ source: "tnt", verifiedAt: hoursAgo(25), revokedAt: null }, now)).toBe("needs_reverify");
    expect(trainerRoleState({ source: "tnt", verifiedAt: hoursAgo(1), revokedAt: hoursAgo(0.5) }, now)).toBe("revoked");
    expect(trainerRoleState({ source: "admin", verifiedAt: hoursAgo(500), revokedAt: null }, now)).toBe("active");
    expect(withinOfflineGrace({ source: "tnt", verifiedAt: hoursAgo(48), revokedAt: null }, now)).toBe(true);
    expect(withinOfflineGrace({ source: "tnt", verifiedAt: hoursAgo(80), revokedAt: null }, now)).toBe(false);
  });

  it("only active staff with role trainer get the role", () => {
    expect(staffGrantsTrainer({ role: "trainer", active: true })).toBe(true);
    expect(staffGrantsTrainer({ role: "Trainer", active: true })).toBe(true);
    expect(staffGrantsTrainer({ role: "trainer", active: false })).toBe(false);
    expect(staffGrantsTrainer({ role: "receptionist", active: true })).toBe(false);
    expect(staffGrantsTrainer(null)).toBe(false);
  });

  it("member access: TNT decides now; a recent relationship only covers TNT outages", () => {
    const now = new Date("2026-12-12T12:00:00Z");
    const recent = new Date(now.getTime() - 3_600_000);
    const old = new Date(now.getTime() - 25 * 3_600_000);
    // TNT is the scope authority: its answer now wins, whatever the sedes.
    expect(trainerScopeDecision({ relationshipVerifiedAt: null, lookup: "allowed", now })).toBe("no_relationship");
    expect(trainerScopeDecision({ relationshipVerifiedAt: old, lookup: "allowed", now })).toBe("allowed");
    expect(trainerScopeDecision({ relationshipVerifiedAt: recent, lookup: "denied", now })).toBe("denied");
    // TNT unreachable: only a relationship confirmed in the last 24 h keeps working.
    expect(trainerScopeDecision({ relationshipVerifiedAt: recent, lookup: "unreachable", now })).toBe("allowed_cached");
    expect(trainerScopeDecision({ relationshipVerifiedAt: old, lookup: "unreachable", now })).toBe("unavailable");
    expect(relationshipIsFresh(hoursAgo(23), now)).toBe(true);
    expect(relationshipIsFresh(hoursAgo(25), now)).toBe(false);
  });

  it("templates: owner always, others only when shared with one of their sedes", () => {
    const t = { ownerUserId: "a", shared: true, sharedGymIds: ["g1"] };
    expect(templateVisibleTo(t, { userId: "a", gymIds: [] })).toBe(true);
    expect(templateVisibleTo(t, { userId: "b", gymIds: ["g1", "g9"] })).toBe(true);
    expect(templateVisibleTo(t, { userId: "b", gymIds: ["g2"] })).toBe(false);
    expect(templateVisibleTo({ ...t, shared: false }, { userId: "b", gymIds: ["g1"] })).toBe(false);
  });
});

describe("trainer member card", () => {
  it("lists up to three plan sedes, then +N; null without a current plan", () => {
    expect(accessGymsLabel([])).toBeNull();
    expect(accessGymsLabel(["Sede Uno"])).toBe("Sede Uno");
    expect(accessGymsLabel(["A", "B", "C"])).toBe("A · B · C");
    expect(accessGymsLabel(["A", "B", "C", "D", "E"])).toBe("A · B · C +2");
  });

  it("membershipActive is about entering today (false while frozen), never 'membresía no activa'", () => {
    expect(entryTodayChip(true)).toEqual({ label: "Puede entrar hoy", tone: "success" });
    expect(entryTodayChip(false)).toEqual({ label: "No puede entrar hoy", tone: "warning" });
  });
});
