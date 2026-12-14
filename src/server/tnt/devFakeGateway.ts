/**
 * DEVELOPMENT-ONLY in-memory TNT, to try the integration screens locally without the
 * real TNT API. Enabled only by `TNT_DEV_FAKE=true` with NODE_ENV=development and no
 * TNT_API_URL (src/server/tnt/config.ts); the constructor refuses to run in production.
 * All data is fictional (example.com emails, "Demo" sedes). Shapes and status strings
 * follow the contract (docs/integrations/jamgym.md in tnt-api).
 *
 * | Email / code                      | What it is                                                   |
 * | --------------------------------- | ------------------------------------------------------------ |
 * | socia@example.com / TNT1001       | Current member, all sedes, home Sede Demo Centro (DNI 12345678) |
 * | socio2@example.com / TNT1002      | Frozen member (current), Sede Demo Norte only (DNI 87654321) |
 * | TNT1003                           | Member without contact email nor membership (DNI 11112222)   |
 * | vencida@example.com / TNT1004     | Expired membership, Sede Demo Centro (DNI 22223333)          |
 * | pendiente@example.com / TNT1005   | Membership pending payment, Sede Demo Norte (DNI 33334444)   |
 * | entrenador@example.com            | Active trainer of Sede Demo Centro (assigned trainer of TNT1005) |
 * | The emailed code is always 123456.|                                                              |
 *
 * "Entrar con mi correo" (auth/email-challenge): the member emails above get a code
 * (123456); any other email gets the same answer with a challenge that never verifies.
 *
 * Access events (the /acceso welcome): each member's latest event is a check-in from two
 * hours ago; about 6 s after the first call of a visit (a pause of 15 s or more starts a
 * new visit) a new check-in arrives. The "denied" scenario (dev only, `/acceso?demo=denegado`)
 * makes that new event a denial instead.
 *
 * Member photos (Perfil → "Tu foto de socio"): TNT1001 current, TNT1002 expired, TNT1004 in
 * grace (all three with a generated silhouette PNG, never a real person), TNT1003 and
 * TNT1005 without a photo. `/membresia?fotoDemo=vigente|vencida|plazo|sin-foto` previews each
 * status on the linked member (development only).
 *
 * Gym visits (Hoy / Perfil attendance): deterministic dates over the last 400 days. TNT1001
 * goes about 3–4 times a week (with the odd short week), TNT1002 until its freeze started,
 * TNT1004 until its membership expired; TNT1003 and TNT1005 have none.
 */
import { addDays, isoDayOfWeek } from "@/domain/dates";
import type { DocumentType } from "@/domain/tntLink";
import type { TntPhotoInfo } from "@/domain/tntPhoto";
import { today as appToday } from "../clock";
import { syntheticPortraitPng } from "./devPhoto";
import {
  TNT_VISITS_MAX_DAYS,
  TntError,
  type TntAccessEvent,
  type TntMemberPhoto,
  type TntGateway,
  type TntLatestAccessEvent,
  type TntLinkChallenge,
  type TntMemberMatch,
  type TntMemberSummary,
  type TntMemberVisits,
  type TntStaff,
  type TntTrainerMemberLookup,
} from "./port";

interface FakeMember {
  summary: Omit<TntMemberSummary, "access">;
  email: string | null;
  firstName: string;
  lastInitial: string;
  document: { type: DocumentType; number: string };
  /** Sedes the current membership may enter ("all" = all_gyms). */
  accessGymIds: string[] | "all";
  assignedTrainerId: string | null;
  photo: TntPhotoInfo;
  /** Background of the generated silhouette (null: no photo in TNT). */
  photoColor: readonly [number, number, number] | null;
}

const CENTRO = { id: "demo-gym-1", name: "Sede Demo Centro", address: "Av. Ejemplo 123", district: "Distrito Demo" };
const NORTE = { id: "demo-gym-2", name: "Sede Demo Norte", address: "Calle Prueba 456", district: "Distrito Norte" };
const GYMS = [CENTRO, NORTE];

const addDaysIso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const addDaysInstant = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

function members(): FakeMember[] {
  return [
    {
      email: "socia@example.com",
      firstName: "Ana",
      lastInitial: "T",
      document: { type: "dni", number: "12345678" },
      accessGymIds: "all",
      assignedTrainerId: null,
      photo: { status: "current", expiresAt: addDaysInstant(120), graceUntil: null },
      photoColor: [92, 110, 130],
      summary: {
        member: { id: "demo-member-1001", code: "TNT1001", displayName: "Ana T.", status: "active" },
        homeGym: CENTRO,
        membership: {
          isCurrent: true,
          blockReason: "none",
          current: {
            planName: "Plan Demo Anual",
            status: "active",
            startDate: addDaysIso(-200),
            endDate: addDaysIso(165),
            accessScope: "all_gyms",
            gymNames: [CENTRO.name, NORTE.name],
          },
          scheduled: {
            planName: "Plan Demo Trimestral",
            status: "scheduled",
            startDate: addDaysIso(166),
            endDate: addDaysIso(256),
            accessScope: "single_gym",
            gymNames: [CENTRO.name],
          },
        },
        freeze: { active: false, startsOn: null, resumeOn: null, daysLeftThisMembership: 15 },
      },
    },
    {
      email: "socio2@example.com",
      firstName: "Bruno",
      lastInitial: "R",
      document: { type: "dni", number: "87654321" },
      accessGymIds: [NORTE.id],
      assignedTrainerId: null,
      photo: { status: "expired", expiresAt: addDaysInstant(-15), graceUntil: null },
      photoColor: [120, 98, 84],
      summary: {
        // Frozen is a membership state: the member stays "active" and the membership is current.
        member: { id: "demo-member-1002", code: "TNT1002", displayName: "Bruno R.", status: "active" },
        homeGym: NORTE,
        membership: {
          isCurrent: true,
          blockReason: "none",
          current: {
            planName: "Plan Demo Mensual",
            status: "frozen",
            startDate: addDaysIso(-20),
            endDate: addDaysIso(17),
            accessScope: "single_gym",
            gymNames: [NORTE.name],
          },
          scheduled: null,
        },
        freeze: { active: true, startsOn: addDaysIso(-3), resumeOn: addDaysIso(4), daysLeftThisMembership: 3 },
      },
    },
    {
      email: null,
      firstName: "Carla",
      lastInitial: "M",
      document: { type: "dni", number: "11112222" },
      accessGymIds: [],
      assignedTrainerId: null,
      photo: { status: "missing", expiresAt: null, graceUntil: null },
      photoColor: null,
      summary: {
        member: { id: "demo-member-1003", code: "TNT1003", displayName: "Carla M.", status: "active" },
        homeGym: CENTRO,
        membership: { isCurrent: false, blockReason: "no_membership", current: null, scheduled: null },
        freeze: null,
      },
    },
    {
      email: "vencida@example.com",
      firstName: "Elena",
      lastInitial: "V",
      document: { type: "dni", number: "22223333" },
      accessGymIds: [CENTRO.id],
      assignedTrainerId: null,
      photo: { status: "grace", expiresAt: addDaysInstant(-5), graceUntil: addDaysInstant(20) },
      photoColor: [84, 116, 98],
      summary: {
        member: { id: "demo-member-1004", code: "TNT1004", displayName: "Elena V.", status: "active" },
        homeGym: CENTRO,
        membership: {
          isCurrent: false,
          blockReason: "expired",
          current: {
            planName: "Plan Demo Mensual",
            status: "expired",
            startDate: addDaysIso(-40),
            endDate: addDaysIso(-10),
            accessScope: "single_gym",
            gymNames: [CENTRO.name],
          },
          scheduled: null,
        },
        freeze: { active: false, startsOn: null, resumeOn: null, daysLeftThisMembership: 0 },
      },
    },
    {
      email: "pendiente@example.com",
      firstName: "Pablo",
      lastInitial: "S",
      document: { type: "dni", number: "33334444" },
      accessGymIds: [],
      assignedTrainerId: "demo-staff-1",
      photo: { status: "missing", expiresAt: null, graceUntil: null },
      photoColor: null,
      summary: {
        member: { id: "demo-member-1005", code: "TNT1005", displayName: "Pablo S.", status: "active" },
        homeGym: NORTE,
        membership: { isCurrent: false, blockReason: "pending_payment", current: null, scheduled: null },
        freeze: null,
      },
    },
  ];
}

const STAFF: (TntStaff & { email: string })[] = [
  { email: "entrenador@example.com", id: "demo-staff-1", role: "trainer", active: true, gymIds: [CENTRO.id], external: false, displayName: "Diego (demo)" },
];

export const DEV_FAKE_OTP = "123456";

/** Which kind of new event the access demo produces (development only). */
export type DevAccessScenario = "granted" | "denied" | "photo_required" | "photo_expired" | "contract_required";

/** The new check-in arrives this long after the first call of a visit. */
export const DEV_ACCESS_EVENT_DELAY_MS = 6_000;
/** A pause between calls at least this long means a new visit to /acceso: the demo plays again. */
export const DEV_ACCESS_NEW_VISIT_MS = 15_000;
/** Denial copy for each demo scenario: the same sentences TNT sends (JAMGYM_DENIAL_MESSAGES in TNT). */
const DEV_DENIED_REASONS: Record<Exclude<DevAccessScenario, "granted">, string> = {
  denied: "Tu plan no permite ingresar en esta sede.",
  photo_required: "Falta tu foto de socio. Acércate a recepción.",
  photo_expired: "Tu foto de socio venció. Acércate a recepción.",
  contract_required: "Falta firmar tu contrato. Acércate a recepción.",
};

/**
 * Visit pattern per demo member code: the ISO weekdays they usually go, the chance (0–100) of
 * going on one of those days, and the window of days ago with visits (`until` 0 = today).
 */
const DEV_VISIT_PATTERNS: Readonly<Record<string, { days: readonly number[]; rate: number; since: number; until: number }>> = {
  TNT1001: { days: [1, 2, 3, 5, 6], rate: 72, since: 330, until: 0 },
  TNT1002: { days: [2, 4, 6], rate: 85, since: 20, until: 4 },
  TNT1004: { days: [1, 3, 5], rate: 80, since: 40, until: 11 },
};

/** FNV-1a: a stable pseudo-random number per member and date (the demo never changes between calls). */
function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/** The demo member's visit dates from `from` to `today`, ascending. */
export function devVisitDates(memberCode: string, from: string, today: string): string[] {
  const pattern = DEV_VISIT_PATTERNS[memberCode];
  if (!pattern) return [];
  const start = [from, addDays(today, -pattern.since)].reduce((a, b) => (a > b ? a : b));
  const end = addDays(today, -pattern.until);
  const dates: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (pattern.days.includes(isoDayOfWeek(d)) && stableHash(`${memberCode}:${d}`) % 100 < pattern.rate) dates.push(d);
  }
  return dates;
}

interface AccessDemo {
  lastCallAt: number;
  /** When the next new event appears (null: already delivered in this visit). */
  arrivesAt: number | null;
  latest: TntAccessEvent;
  sequence: number;
}

export class DevFakeTntGateway implements TntGateway {
  readonly kind = "dev-fake" as const;
  private readonly challenges = new Map<string, string>();
  private readonly accessDemos = new Map<string, AccessDemo>();

  constructor() {
    if (process.env.NODE_ENV === "production") throw new Error("The fake TNT gateway cannot run in production");
  }

  private find(predicate: (m: FakeMember) => boolean, operation: string): FakeMember {
    const member = members().find(predicate);
    if (!member) throw new TntError("not_found", operation, 404);
    return member;
  }

  async resolveMemberByEmail(email: string): Promise<TntMemberMatch> {
    const m = this.find((x) => x.email === email.trim().toLowerCase(), "members/resolve-email");
    const s = m.summary;
    return {
      id: s.member.id,
      code: s.member.code,
      firstName: m.firstName,
      lastInitial: m.lastInitial,
      status: s.member.status,
      homeGym: { id: s.homeGym!.id, name: s.homeGym!.name },
    };
  }

  async getMemberSummary(memberId: string): Promise<TntMemberSummary> {
    const m = this.find((x) => x.summary.member.id === memberId, "members/summary");
    // Contract: the QR payload is exactly the member code.
    return {
      ...m.summary,
      membership: { ...m.summary.membership, isCurrent: m.summary.membership.isCurrent === true, blockReason: m.summary.membership.blockReason ?? "no_membership" },
      access: { qrPayload: m.summary.member.code, qrFormat: "text" },
      photo: m.photo,
    };
  }

  async memberPhoto(memberId: string, options: { ifNoneMatch?: string | null } = {}): Promise<TntMemberPhoto> {
    const m = this.find((x) => x.summary.member.id === memberId, "members/photo");
    if (!m.photoColor) return { kind: "none" };
    const etag = `"demo-photo-${m.summary.member.code}-1"`;
    if (options.ifNoneMatch === etag) return { kind: "not_modified", etag };
    return { kind: "photo", bytes: syntheticPortraitPng(240, m.photoColor), contentType: "image/png", etag };
  }

  async requestLinkChallenge(input: { code: string; documentType: DocumentType; documentNumber: string }): Promise<TntLinkChallenge> {
    const m = members().find(
      (x) => x.summary.member.code === input.code && x.document.type === input.documentType && x.document.number === input.documentNumber,
    );
    // Same generic answer for a wrong code or document (no enumeration).
    if (!m) throw new TntError("not_found", "link/challenge", 404);
    if (!m.email) throw new TntError("no_contact", "link/challenge", 422);
    const challengeId = `demo-challenge-${crypto.randomUUID()}`;
    this.challenges.set(challengeId, m.summary.member.id);
    const [user, domain] = m.email.split("@");
    return {
      challengeId,
      channel: "email",
      maskedDestination: `${user!.slice(0, 1)}***@${domain}`,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };
  }

  /**
   * Email sign-in: a demo member's email gets a real challenge (code 123456); any other
   * email gets the same answer with a random id that never verifies (anti-enumeration).
   * The masked destination is always the email that was typed.
   */
  async emailLoginChallenge(email: string): Promise<TntLinkChallenge> {
    const typed = email.trim().toLowerCase();
    const challengeId = `demo-challenge-${crypto.randomUUID()}`;
    const m = members().find((x) => x.email !== null && x.email === typed);
    if (m) this.challenges.set(challengeId, m.summary.member.id);
    const [user, domain] = typed.split("@");
    return {
      challengeId,
      channel: "email",
      maskedDestination: `${(user ?? "").slice(0, 1)}***@${domain ?? ""}`,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };
  }

  async verifyLinkChallenge(input: { challengeId: string; otp: string }): Promise<{ memberId: string }> {
    const memberId = this.challenges.get(input.challengeId);
    if (!memberId || input.otp !== DEV_FAKE_OTP) throw new TntError("otp_invalid", "link/verify", 400);
    this.challenges.delete(input.challengeId);
    return { memberId };
  }

  async resolveStaffByEmail(email: string): Promise<TntStaff> {
    const staff = STAFF.find((s) => s.email === email.trim().toLowerCase());
    if (!staff) throw new TntError("not_found", "staff/resolve-email", 404);
    const { email: _email, ...rest } = staff;
    void _email;
    return rest;
  }

  async trainerMemberLookup(input: { staffId: string; code: string }): Promise<TntTrainerMemberLookup> {
    const staff = STAFF.find((s) => s.id === input.staffId && s.active && s.role === "trainer");
    if (!staff) throw new TntError("forbidden", "trainer/member-lookup", 403);
    const m = this.find((x) => x.summary.member.code === input.code, "trainer/member-lookup");
    // Same scope rule as TNT: assigned trainer, or the current membership's plan access
    // covers one of the trainer's sedes (the home sede alone grants nothing).
    const current = m.summary.membership.isCurrent === true;
    const accessIds = !current ? [] : m.accessGymIds === "all" ? GYMS.map((g) => g.id) : m.accessGymIds;
    const inScope = m.assignedTrainerId === staff.id || accessIds.some((id) => staff.gymIds.includes(id));
    // Out of scope answers exactly like an unknown code.
    if (!inScope) throw new TntError("not_found", "trainer/member-lookup", 404);
    return {
      id: m.summary.member.id,
      code: m.summary.member.code,
      displayName: m.summary.member.displayName,
      homeGymName: m.summary.homeGym?.name ?? null,
      membershipActive: m.summary.member.status === "active" && m.summary.membership.current?.status === "active",
      accessGymNames: GYMS.filter((g) => accessIds.includes(g.id))
        .map((g) => g.name)
        .sort(),
    };
  }

  async getMemberVisits(memberId: string, from?: string): Promise<TntMemberVisits> {
    const m = this.find((x) => x.summary.member.id === memberId, "members/visits");
    if (from !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new TntError("invalid", "members/visits", 400);
    const today = appToday();
    const earliest = addDays(today, -TNT_VISITS_MAX_DAYS);
    const start = from && from > earliest ? from : earliest;
    return { supported: true, visits: devVisitDates(m.summary.member.code, start, today) };
  }

  async latestAccessEvent(memberId: string, scenario: DevAccessScenario = "granted", now: number = Date.now()): Promise<TntLatestAccessEvent> {
    const m = this.find((x) => x.summary.member.id === memberId, "access-events/latest");
    const gymName = m.summary.homeGym?.name ?? null;
    let demo = this.accessDemos.get(memberId);
    if (!demo) {
      const occurredAt = new Date(now - 2 * 3_600_000).toISOString();
      demo = {
        lastCallAt: now,
        arrivesAt: now + DEV_ACCESS_EVENT_DELAY_MS,
        latest: { id: `att_demo_${memberId}_0`, occurredAt, outcome: "granted", reason: null, gymName },
        sequence: 0,
      };
      this.accessDemos.set(memberId, demo);
    } else if (now - demo.lastCallAt >= DEV_ACCESS_NEW_VISIT_MS) {
      demo.arrivesAt = now + DEV_ACCESS_EVENT_DELAY_MS;
    }
    demo.lastCallAt = now;
    if (demo.arrivesAt !== null && now >= demo.arrivesAt) {
      demo.sequence += 1;
      const occurredAt = new Date(demo.arrivesAt).toISOString();
      demo.latest =
        scenario !== "granted"
          ? { id: `den_demo_${memberId}_${demo.sequence}`, occurredAt, outcome: "denied", reason: DEV_DENIED_REASONS[scenario], gymName }
          : { id: `att_demo_${memberId}_${demo.sequence}`, occurredAt, outcome: "granted", reason: null, gymName };
      demo.arrivesAt = null;
    }
    return { supported: true, event: { ...demo.latest } };
  }
}
