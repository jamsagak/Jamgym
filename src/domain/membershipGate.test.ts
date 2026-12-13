import { describe, expect, it } from "vitest";
import {
  decideMembershipGate,
  MEMBERSHIP_GRACE_HOURS,
  membershipBlockCopy,
  membershipBlockPlan,
  membershipCacheUse,
  membershipRecheckLabel,
  membershipRecheckMessage,
  parseBlockReason,
  TNT_BLOCK_REASONS,
  type MembershipBlockReason,
  type MembershipCheck,
  type MembershipGateInput,
  type MembershipVerdict,
} from "./membershipGate";

const now = new Date("2026-12-12T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

const linked = (check: MembershipCheck | null, extra: Partial<MembershipGateInput> = {}) =>
  decideMembershipGate({ bypass: false, tntEnabled: true, linked: true, unlinkedTntMember: false, check, now, ...extra });
const verified = (isCurrent: boolean, blockReason: string) =>
  ({ kind: "verified", verdict: { isCurrent, blockReason: parseBlockReason(blockReason), verifiedAt: now } }) as const;
const unreachable = (lastKnown: { isCurrent: boolean; blockReason: string; hours: number } | null): MembershipCheck => ({
  kind: "unreachable",
  lastKnown: lastKnown ? { isCurrent: lastKnown.isCurrent, blockReason: parseBlockReason(lastKnown.blockReason), verifiedAt: hoursAgo(lastKnown.hours) } : null,
});

describe("membership gate: TNT decides (isCurrent / blockReason)", () => {
  it("current and frozen memberships are allowed (frozen counts as current in TNT)", () => {
    expect(linked(verified(true, "none"))).toEqual({ access: "allowed", via: "current" });
  });

  it("expired, pending payment, no membership and the other TNT reasons block with that reason", () => {
    for (const reason of ["expired", "pending_payment", "no_membership", "not_started", "suspended", "member_inactive"] as const) {
      expect(linked(verified(false, reason))).toEqual({ access: "blocked", reason });
    }
  });

  it("isCurrent is the authority: an unknown or contradictory reason still blocks", () => {
    expect(linked(verified(false, "debt_review"))).toEqual({ access: "blocked", reason: "unknown" });
    expect(linked(verified(false, "none"))).toEqual({ access: "blocked", reason: "unknown" });
  });

  it("TNT no longer knows the linked member → blocked as no membership", () => {
    expect(linked({ kind: "not_found" })).toEqual({ access: "blocked", reason: "no_membership" });
  });

  it("TNT down: verified current within the last 24 h keeps access; beyond it, unverified", () => {
    expect(linked(unreachable({ isCurrent: true, blockReason: "none", hours: 2 }))).toEqual({ access: "allowed", via: "grace" });
    expect(linked(unreachable({ isCurrent: true, blockReason: "none", hours: MEMBERSHIP_GRACE_HOURS - 0.1 }))).toEqual({ access: "allowed", via: "grace" });
    expect(linked(unreachable({ isCurrent: true, blockReason: "none", hours: MEMBERSHIP_GRACE_HOURS }))).toEqual({ access: "blocked", reason: "unverified" });
    expect(linked(unreachable({ isCurrent: true, blockReason: "none", hours: 30 }))).toEqual({ access: "blocked", reason: "unverified" });
  });

  it("TNT down without a previous current verdict → unverified", () => {
    expect(linked(unreachable(null))).toEqual({ access: "blocked", reason: "unverified" });
    expect(linked(unreachable({ isCurrent: false, blockReason: "expired", hours: 1 }))).toEqual({ access: "blocked", reason: "unverified" });
    expect(linked(null)).toEqual({ access: "blocked", reason: "unverified" });
  });

  it("bypass roles (admins, trainers/staff, manual invites) are never gated", () => {
    expect(linked(verified(false, "expired"), { bypass: true })).toEqual({ access: "allowed", via: "bypass" });
    expect(linked(unreachable(null), { bypass: true })).toEqual({ access: "allowed", via: "bypass" });
  });

  it("TNT integration off: nothing to check", () => {
    expect(linked(verified(false, "expired"), { tntEnabled: false })).toEqual({ access: "allowed", via: "tnt_disabled" });
  });

  it("unlinked TNT members must link first; unlinked non-members are not gated", () => {
    expect(decideMembershipGate({ bypass: false, tntEnabled: true, linked: false, unlinkedTntMember: true, check: null, now })).toEqual({
      access: "link_required",
    });
    expect(decideMembershipGate({ bypass: false, tntEnabled: true, linked: false, unlinkedTntMember: false, check: null, now })).toEqual({
      access: "allowed",
      via: "not_member",
    });
  });

  it("parseBlockReason keeps the contract's values and maps anything else to unknown", () => {
    for (const reason of TNT_BLOCK_REASONS) expect(parseBlockReason(reason)).toBe(reason);
    expect(parseBlockReason(" EXPIRED ")).toBe("expired");
    expect(parseBlockReason("something_new")).toBe("unknown");
    expect(parseBlockReason(undefined)).toBe("unknown");
  });
});

describe("blocking screen copy", () => {
  it("names the sede and adapts the message to the reason", () => {
    const expired = membershipBlockCopy("expired", "Sede Centro");
    expect(expired.title).toBe("Tu membresía no está vigente");
    expect(expired.body).toContain("Acércate a recepción de tu sede Sede Centro");
    expect(expired.body).toMatch(/venció/);
    expect(membershipBlockCopy("pending_payment", "Sede Centro").body).toBe(
      "Tu membresía tiene un pago pendiente. Acércate a recepción de tu sede Sede Centro para regularizar tu pago.",
    );
    expect(membershipBlockCopy("no_membership", "Sede Norte").body).toMatch(/No encontramos una membresía activa.*Sede Norte/);
    expect(membershipBlockCopy("not_started", "Sede Norte").body).toMatch(/todavía no ha empezado.*acércate a recepción de tu sede Sede Norte/);
    expect(membershipBlockCopy("suspended", null).body).toMatch(/suspendida\. Acércate a recepción de tu sede para/);
    expect(membershipBlockCopy("unknown", "Sede Centro").body).toBe("Acércate a recepción de tu sede Sede Centro para regularizar tu pago.");
  });

  it("suspended / inactive member records: the title is about the account, not the (still current) membership", () => {
    expect(membershipBlockCopy("suspended", "Sede Centro").title).toBe("Tu cuenta de socio no está activa");
    expect(membershipBlockCopy("member_inactive", "Sede Centro").title).toBe("Tu cuenta de socio no está activa");
    expect(membershipBlockCopy("expired", "Sede Centro").title).toBe("Tu membresía no está vigente");
  });

  it("not started: names the start date when TNT gave one", () => {
    expect(membershipBlockCopy("not_started", "Sede Norte", "2027-01-12").body).toMatch(/Podrás usar la app desde el 12 ene 2027\./);
    expect(membershipBlockCopy("not_started", "Sede Norte").body).toMatch(/desde su fecha de inicio/);
  });

  it("TNT unreachable says it could not verify, never that the membership expired", () => {
    const copy = membershipBlockCopy("unverified", "Sede Centro");
    expect(copy.title).toBe("No pudimos verificar tu membresía");
    expect(copy.body).not.toMatch(/venció|pago pendiente/);
  });

  it("every reason has a non-empty Spanish title and body", () => {
    const reasons: MembershipBlockReason[] = ["expired", "pending_payment", "no_membership", "not_started", "suspended", "member_inactive", "unknown", "unverified"];
    for (const reason of reasons) {
      const copy = membershipBlockCopy(reason, "Sede X");
      expect(copy.title.length).toBeGreaterThan(5);
      expect(copy.body.length).toBeGreaterThan(20);
    }
  });
});

describe("blocking screen: plan card and re-check button", () => {
  const period = (status: string, extra: Partial<{ startDate: string; endDate: string }> = {}) => ({
    planName: "Plan Demo",
    status,
    startDate: extra.startDate ?? "2026-11-01",
    endDate: extra.endDate ?? "2026-12-30",
    accessScope: "single_gym",
    gymNames: ["Sede Demo"],
  });

  it("suspended / member_inactive: the plan is still active in TNT, so no green 'Activa' chip; the chip names the account", () => {
    const membership = { current: period("active"), scheduled: null };
    expect(membershipBlockPlan("suspended", membership)).toEqual({ planName: "Plan Demo", dateLabel: "Fin", date: "2026-12-30", chip: { label: "Cuenta suspendida", tone: "danger" } });
    expect(membershipBlockPlan("member_inactive", membership)?.chip).toEqual({ label: "Ficha inactiva", tone: "danger" });
    for (const reason of ["suspended", "member_inactive", "pending_payment", "no_membership", "unknown", "not_started", "expired"] as const) {
      expect(membershipBlockPlan(reason, membership)?.chip?.tone).not.toBe("success");
    }
  });

  it("expired shows Vencida and the end date", () => {
    expect(membershipBlockPlan("expired", { current: period("expired"), scheduled: null })).toEqual({
      planName: "Plan Demo",
      dateLabel: "Fin",
      date: "2026-12-30",
      chip: { label: "Vencida", tone: "danger" },
    });
  });

  it("not started shows the START date, from the current plan or, without one, the scheduled plan", () => {
    expect(membershipBlockPlan("not_started", { current: period("not_started", { startDate: "2027-01-12" }), scheduled: null })).toMatchObject({
      dateLabel: "Inicio",
      date: "2027-01-12",
      chip: { label: "Por empezar" },
    });
    expect(membershipBlockPlan("not_started", { current: null, scheduled: period("scheduled", { startDate: "2027-02-01" }) })).toMatchObject({
      dateLabel: "Inicio",
      date: "2027-02-01",
      chip: { label: "Por empezar" },
    });
    expect(membershipBlockPlan("not_started", { current: null, scheduled: null })).toBeNull();
  });

  it("unverified (possibly old data) and no snapshot show no plan card", () => {
    expect(membershipBlockPlan("unverified", { current: period("active"), scheduled: null })).toBeNull();
    expect(membershipBlockPlan("expired", null)).toBeNull();
  });

  it("'Ya pagué' only when paying unblocks; the not-current message follows the reason", () => {
    for (const reason of ["expired", "pending_payment", "no_membership"] as const) {
      expect(membershipRecheckLabel(reason)).toBe("Ya pagué, volver a comprobar");
      expect(membershipRecheckMessage(reason)).toMatch(/Si acabas de pagar/);
    }
    for (const reason of ["unverified", "not_started", "suspended", "member_inactive", "unknown"] as const) {
      expect(membershipRecheckLabel(reason)).toBe("Volver a comprobar");
      expect(membershipRecheckMessage(reason)).not.toMatch(/pag/);
    }
    expect(membershipRecheckMessage("unverified")).toMatch(/No pudimos consultar/);
  });
});

describe("membership cache use (stale-while-revalidate only for a current verdict within grace)", () => {
  const TTL = 12;
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);
  const cached = (isCurrent: boolean, verifiedAt: Date): MembershipVerdict => ({
    isCurrent,
    blockReason: isCurrent ? "none" : "expired",
    verifiedAt,
  });

  it("no cached verdict: ask TNT inline", () => {
    expect(membershipCacheUse(null, now, TTL)).toBe("live");
  });

  it("fresh (younger than the TTL): used as is, current or blocked", () => {
    expect(membershipCacheUse(cached(true, minutesAgo(0)), now, TTL)).toBe("fresh");
    expect(membershipCacheUse(cached(true, minutesAgo(11.9)), now, TTL)).toBe("fresh");
    expect(membershipCacheUse(cached(false, minutesAgo(5)), now, TTL)).toBe("fresh");
  });

  it("stale and current within the grace window: decide now, refresh in the background", () => {
    expect(membershipCacheUse(cached(true, minutesAgo(12)), now, TTL)).toBe("revalidate");
    expect(membershipCacheUse(cached(true, hoursAgo(5)), now, TTL)).toBe("revalidate");
    expect(membershipCacheUse(cached(true, hoursAgo(MEMBERSHIP_GRACE_HOURS - 0.01)), now, TTL)).toBe("revalidate");
  });

  it("stale and blocked: ask TNT inline (someone who just paid gets in at once)", () => {
    expect(membershipCacheUse(cached(false, minutesAgo(13)), now, TTL)).toBe("live");
    expect(membershipCacheUse(cached(false, hoursAgo(2)), now, TTL)).toBe("live");
  });

  it("current but beyond the grace window: ask TNT inline", () => {
    expect(membershipCacheUse(cached(true, hoursAgo(MEMBERSHIP_GRACE_HOURS)), now, TTL)).toBe("live");
    expect(membershipCacheUse(cached(true, hoursAgo(72)), now, TTL)).toBe("live");
  });
});
