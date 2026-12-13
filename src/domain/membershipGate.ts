/**
 * Membership access gate: whether a signed-in person may use the app right now. Pure,
 * no DB. TNT is the authority on membership validity (summary `membership.isCurrent` /
 * `membership.blockReason`); the app never computes validity from dates or statuses.
 *
 * Rules (owner decision 2026-12-12):
 * - Bypass: admins / owner, active trainers or TNT staff, and manual invites (testers).
 * - TNT integration off → nothing to check (allowed).
 * - Not linked: when TNT says the email is a member, they must link first; otherwise
 *   (no TNT membership involved) allowed.
 * - Linked: allowed only when TNT says the membership is current (frozen counts as
 *   current). When TNT cannot be reached, a member verified current within the last
 *   MEMBERSHIP_GRACE_HOURS keeps access; everyone else is blocked as "unverified".
 * Blocking never deletes data.
 */
import { formatTntDate, isSnapshotFresh, membershipStatusLabel, type StatusTone, type TntMembershipPeriod } from "./tntMembership";

/** blockReason values of the TNT contract (`none` = current). */
export const TNT_BLOCK_REASONS = ["none", "suspended", "member_inactive", "not_started", "expired", "pending_payment", "no_membership"] as const;
export type TntBlockReason = (typeof TNT_BLOCK_REASONS)[number];

/** Why the app is blocked: TNT's reason, "unknown" (a value TNT added later) or "unverified" (TNT unreachable). */
export type MembershipBlockReason = Exclude<TntBlockReason, "none"> | "unknown" | "unverified";

/** While TNT is unreachable, a member verified current this recently keeps access. */
export const MEMBERSHIP_GRACE_HOURS = 24;

const HOUR = 3_600_000;

/** TNT's blockReason as a known value ("unknown" for anything this app does not know yet). */
export function parseBlockReason(raw: unknown): TntBlockReason | "unknown" {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return (TNT_BLOCK_REASONS as readonly string[]).includes(value) ? (value as TntBlockReason) : "unknown";
}

/** What TNT last said about the membership (from the summary). */
export interface MembershipVerdict {
  isCurrent: boolean;
  blockReason: TntBlockReason | "unknown";
  /** When TNT gave this answer. */
  verifiedAt: Date;
}

/**
 * The membership check of a linked member:
 * - "verified": TNT answered now, or the cached answer may be used (see membershipCacheUse);
 * - "not_found": TNT no longer knows the linked member;
 * - "unreachable": TNT could not answer; `lastKnown` is the last answer, if any.
 */
export type MembershipCheck =
  | { kind: "verified"; verdict: MembershipVerdict }
  | { kind: "not_found" }
  | { kind: "unreachable"; lastKnown: MembershipVerdict | null };

export interface MembershipGateInput {
  /** Admin / owner, active trainer or TNT staff, or a manual invite. */
  bypass: boolean;
  /** The TNT integration is configured. */
  tntEnabled: boolean;
  linked: boolean;
  /** Not linked, and TNT resolves the signed-in email to a member. */
  unlinkedTntMember: boolean;
  /** Required when linked. */
  check: MembershipCheck | null;
  now: Date;
}

export type MembershipGateDecision =
  | { access: "allowed"; via: "bypass" | "tnt_disabled" | "not_member" | "current" | "grace" }
  | { access: "link_required" }
  | { access: "blocked"; reason: MembershipBlockReason };

const allowed = (via: Extract<MembershipGateDecision, { access: "allowed" }>["via"]): MembershipGateDecision => ({ access: "allowed", via });
const blocked = (reason: MembershipBlockReason): MembershipGateDecision => ({ access: "blocked", reason });

/** Whether an answer from TNT is recent enough to keep access while TNT is unreachable. */
export function withinMembershipGrace(verifiedAt: Date, now: Date): boolean {
  const age = now.getTime() - verifiedAt.getTime();
  return age >= 0 && age < MEMBERSHIP_GRACE_HOURS * HOUR;
}

/**
 * How the access gate uses a linked member's cached TNT verdict (`ttlMinutes` old at most
 * counts as fresh):
 * - "fresh": decide from it;
 * - "revalidate": stale, but the last verdict was current and is within the grace window:
 *   decide from it now and refresh in the background (the NEXT request sees the result);
 * - "live": no verdict, a blocked verdict (someone who just paid gets in at once) or one
 *   beyond the grace window: ask TNT inline.
 */
export type MembershipCacheUse = "fresh" | "revalidate" | "live";

export function membershipCacheUse(cached: MembershipVerdict | null, now: Date, ttlMinutes: number): MembershipCacheUse {
  if (!cached) return "live";
  if (isSnapshotFresh(cached.verifiedAt, now, ttlMinutes)) return "fresh";
  if (cached.isCurrent && withinMembershipGrace(cached.verifiedAt, now)) return "revalidate";
  return "live";
}

export function decideMembershipGate(input: MembershipGateInput): MembershipGateDecision {
  if (input.bypass) return allowed("bypass");
  if (!input.tntEnabled) return allowed("tnt_disabled");
  if (!input.linked) return input.unlinkedTntMember ? { access: "link_required" } : allowed("not_member");

  const check = input.check;
  if (!check) return blocked("unverified");
  switch (check.kind) {
    case "verified": {
      if (check.verdict.isCurrent) return allowed("current");
      // isCurrent is the authority: a "none" reason next to isCurrent=false is not trusted.
      const reason = check.verdict.blockReason;
      return blocked(reason === "none" ? "unknown" : reason);
    }
    case "not_found":
      return blocked("no_membership");
    case "unreachable": {
      const last = check.lastKnown;
      if (last?.isCurrent && withinMembershipGrace(last.verifiedAt, input.now)) return allowed("grace");
      return blocked("unverified");
    }
  }
}

// ---------------------------------------------------------------------------
// Copy of the blocking screen (neutral Spanish)
// ---------------------------------------------------------------------------

export interface MembershipBlockCopy {
  title: string;
  body: string;
}

/** "de tu sede Sede Centro" / "de tu sede" when TNT gave no sede. */
const atDesk = (sede: string | null) => (sede?.trim() ? `Acércate a recepción de tu sede ${sede.trim()}` : "Acércate a recepción de tu sede");

/**
 * Title and message of the blocking screen for `reason`, naming the member's sede when
 * known and, for a membership that has not started, its start date when TNT gave one.
 */
export function membershipBlockCopy(reason: MembershipBlockReason, sede: string | null, startDate: string | null = null): MembershipBlockCopy {
  const title = "Tu membresía no está vigente";
  // Suspended / inactive member record: the membership itself may still be current.
  const memberTitle = "Tu cuenta de socio no está activa";
  switch (reason) {
    case "expired":
      return { title, body: `Tu membresía venció. ${atDesk(sede)} para renovarla y regularizar tu pago.` };
    case "pending_payment":
      return { title, body: `Tu membresía tiene un pago pendiente. ${atDesk(sede)} para regularizar tu pago.` };
    case "no_membership":
      return { title, body: `No encontramos una membresía activa a tu nombre. ${atDesk(sede)} para contratar o renovar tu plan.` };
    case "not_started": {
      const from = startDate ? `desde el ${formatTntDate(startDate)}` : "desde su fecha de inicio";
      return { title, body: `Tu membresía todavía no ha empezado. Podrás usar la app ${from}. Si crees que es un error, ${lower(atDesk(sede))}.` };
    }
    case "suspended":
      return { title: memberTitle, body: `Tu cuenta de socio está suspendida. ${atDesk(sede)} para más información.` };
    case "member_inactive":
      return { title: memberTitle, body: `Tu ficha de socio no está activa. ${atDesk(sede)} para regularizarla.` };
    case "unverified":
      return {
        title: "No pudimos verificar tu membresía",
        body: "Ahora mismo no podemos consultar el sistema del gimnasio. Vuelve a comprobarlo en unos minutos.",
      };
    default:
      return { title, body: `${atDesk(sede)} para regularizar tu pago.` };
  }
}

/** Reasons a payment at reception solves: only these offer "Ya pagué". */
const PAYMENT_REASONS: readonly MembershipBlockReason[] = ["expired", "pending_payment", "no_membership"];

/** Label of the re-check button: "Ya pagué…" only when paying is what unblocks the member. */
export function membershipRecheckLabel(reason: MembershipBlockReason): string {
  return PAYMENT_REASONS.includes(reason) ? "Ya pagué, volver a comprobar" : "Volver a comprobar";
}

/** Message after a re-check that still blocks (TNT answered). */
export function membershipRecheckMessage(reason: MembershipBlockReason): string {
  if (reason === "unverified") return "No pudimos consultar el sistema del gimnasio. Inténtalo de nuevo en unos minutos.";
  if (PAYMENT_REASONS.includes(reason)) return "Tu membresía todavía figura como no vigente. Si acabas de pagar, espera unos minutos y vuelve a comprobar.";
  return "El gimnasio todavía no te da acceso a la app. Si recepción ya lo resolvió, espera unos minutos y vuelve a comprobar.";
}

/** The plan card of the blocking screen. */
export interface BlockPlanCard {
  planName: string;
  dateLabel: "Inicio" | "Fin";
  /** TNT's date (format with formatTntDate). */
  date: string;
  /** Only when it explains the block (never a green "Activa" next to "no está vigente"). */
  chip: { label: string; tone: StatusTone } | null;
}

/**
 * The chip names the reason, never the plan's own status: for suspended / member_inactive
 * TNT still reports the plan as "active", which would read "Activa" under "no está vigente".
 */
const REASON_CHIPS: Partial<Record<MembershipBlockReason, { label: string; tone: StatusTone }>> = {
  expired: membershipStatusLabel("expired"),
  not_started: membershipStatusLabel("not_started"),
  suspended: { label: "Cuenta suspendida", tone: "danger" },
  member_inactive: { label: "Ficha inactiva", tone: "danger" },
};

/**
 * What the blocking screen shows about the plan for `reason` (null: no card).
 * - not_started: the current or the scheduled plan with its START date (Por empezar);
 * - expired: the plan with its end date (Vencida);
 * - suspended / member_inactive: the plan stays current, so the chip names the member
 *   record (Cuenta suspendida / Ficha inactiva);
 * - otherwise the plan without a chip; unverified: nothing (the data may be old).
 */
export function membershipBlockPlan(
  reason: MembershipBlockReason,
  membership: { current: TntMembershipPeriod | null; scheduled: TntMembershipPeriod | null } | null,
): BlockPlanCard | null {
  if (!membership || reason === "unverified") return null;
  if (reason === "not_started") {
    const plan = membership.current ?? membership.scheduled;
    return plan ? { planName: plan.planName, dateLabel: "Inicio", date: plan.startDate, chip: REASON_CHIPS.not_started! } : null;
  }
  const plan = membership.current;
  if (!plan) return null;
  return { planName: plan.planName, dateLabel: "Fin", date: plan.endDate, chip: REASON_CHIPS[reason] ?? null };
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
