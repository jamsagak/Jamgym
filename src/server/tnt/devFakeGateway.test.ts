import { describe, expect, it } from "vitest";
import { DOCUMENT_TYPES } from "@/domain/tntLink";
import { addDays } from "@/domain/dates";
import { today } from "../clock";
import { DEV_ACCESS_EVENT_DELAY_MS, DEV_ACCESS_NEW_VISIT_MS, DevFakeTntGateway, devVisitDates } from "./devFakeGateway";
import { sniffImageType } from "./httpGateway";
import { isTntError, TNT_PHOTO_MAX_BYTES } from "./port";

const kindOf = (promise: Promise<unknown>) => promise.then(() => "ok", (e: unknown) => (isTntError(e) ? e.kind : "other"));

describe("DevFakeTntGateway follows the contract", () => {
  const g = new DevFakeTntGateway();

  it("photos: every status is previewable; a generated PNG for members with a photo, none for the others", async () => {
    const statuses = await Promise.all(
      ["demo-member-1001", "demo-member-1002", "demo-member-1003", "demo-member-1004"].map(async (id) => (await g.getMemberSummary(id)).photo?.status),
    );
    expect(statuses).toEqual(["current", "expired", "missing", "grace"]);
    const photo = await g.memberPhoto("demo-member-1001");
    expect(photo.kind).toBe("photo");
    if (photo.kind !== "photo") return;
    expect(photo.contentType).toBe("image/png");
    expect(sniffImageType(photo.bytes)).toBe("image/png");
    expect(photo.bytes.byteLength).toBeLessThan(TNT_PHOTO_MAX_BYTES);
    expect(await g.memberPhoto("demo-member-1001", { ifNoneMatch: photo.etag })).toEqual({ kind: "not_modified", etag: photo.etag });
    expect(await g.memberPhoto("demo-member-1003")).toEqual({ kind: "none" });
    expect(await kindOf(g.memberPhoto("nobody"))).toBe("not_found");
  });

  it("summary: TNT's isCurrent / blockReason, contract status strings, QR = member code", async () => {
    const frozen = await g.getMemberSummary("demo-member-1002");
    expect(frozen.member.status).toBe("active");
    expect(frozen.membership).toMatchObject({ isCurrent: true, blockReason: "none", current: { status: "frozen", accessScope: "single_gym" } });
    expect(frozen.access.qrPayload).toBe(frozen.member.code);
    expect((await g.getMemberSummary("demo-member-1004")).membership).toMatchObject({ isCurrent: false, blockReason: "expired" });
    expect((await g.getMemberSummary("demo-member-1005")).membership).toMatchObject({ isCurrent: false, blockReason: "pending_payment", current: null });
    for (const id of ["demo-member-1001", "demo-member-1002", "demo-member-1003", "demo-member-1004", "demo-member-1005"]) {
      const { membership } = await g.getMemberSummary(id);
      expect(membership.isCurrent).toBe(membership.blockReason === "none");
      for (const period of [membership.current, membership.scheduled]) {
        if (period) expect(["single_gym", "all_gyms", "selected_gyms"]).toContain(period.accessScope);
      }
    }
  });

  it("trainer lookup: plan access or assigned trainer; out of scope is a 404 like an unknown code", async () => {
    expect(await g.trainerMemberLookup({ staffId: "demo-staff-1", code: "TNT1001" })).toMatchObject({
      accessGymNames: ["Sede Demo Centro", "Sede Demo Norte"],
      membershipActive: true,
    });
    // Frozen, plan only for Norte: outside the Centro trainer's scope.
    expect(await kindOf(g.trainerMemberLookup({ staffId: "demo-staff-1", code: "TNT1002" }))).toBe("not_found");
    // No current membership: only the assigned trainer sees him.
    expect(await g.trainerMemberLookup({ staffId: "demo-staff-1", code: "TNT1005" })).toMatchObject({ accessGymNames: [], membershipActive: false });
    expect(await kindOf(g.trainerMemberLookup({ staffId: "demo-staff-1", code: "NOPE" }))).toBe("not_found");
    expect(await kindOf(g.trainerMemberLookup({ staffId: "nobody", code: "TNT1001" }))).toBe("forbidden");
  });

  it("document types are exactly the contract's (dni, ce, passport)", () => {
    expect([...DOCUMENT_TYPES]).toEqual(["dni", "ce", "passport"]);
  });

  it("access events: the baseline at first, a new check-in ~6 s into a visit, again on the next visit", async () => {
    const fake = new DevFakeTntGateway();
    const t0 = 1_800_000_000_000;
    const first = await fake.latestAccessEvent("demo-member-1001", "granted", t0);
    expect(first).toMatchObject({ supported: true, event: { outcome: "granted", reason: null, gymName: "Sede Demo Centro" } });
    const baseline = first.supported ? first.event! : null;
    expect(Date.parse(baseline!.occurredAt)).toBeLessThan(t0);

    // Polling every 2.5 s: same event until the delay has passed, then a new granted one.
    expect(await fake.latestAccessEvent("demo-member-1001", "granted", t0 + 2_500)).toEqual(first);
    const arrived = await fake.latestAccessEvent("demo-member-1001", "granted", t0 + DEV_ACCESS_EVENT_DELAY_MS);
    expect(arrived).toMatchObject({ supported: true, event: { outcome: "granted", occurredAt: new Date(t0 + DEV_ACCESS_EVENT_DELAY_MS).toISOString() } });
    expect(arrived.supported && arrived.event!.id).not.toBe(baseline!.id);
    // Only one per visit.
    expect(await fake.latestAccessEvent("demo-member-1001", "granted", t0 + 8_500)).toEqual(arrived);

    // A later visit plays it again; the denied scenario makes it a denial with a member-facing reason.
    const visit = t0 + 8_500 + DEV_ACCESS_NEW_VISIT_MS;
    expect(await fake.latestAccessEvent("demo-member-1001", "denied", visit)).toEqual(arrived);
    const denied = await fake.latestAccessEvent("demo-member-1001", "denied", visit + DEV_ACCESS_EVENT_DELAY_MS);
    expect(denied).toMatchObject({ supported: true, event: { outcome: "denied", reason: expect.stringMatching(/^Tu plan/) } });
    expect(denied.supported && denied.event!.id.startsWith("den_")).toBe(true);

    // Each member has their own demo; unknown members are a contract 404.
    expect((await fake.latestAccessEvent("demo-member-1002", "granted", visit)).supported).toBe(true);
    expect(await kindOf(fake.latestAccessEvent("nobody"))).toBe("not_found");
  });
});

describe("DevFakeTntGateway visits", () => {
  const g = new DevFakeTntGateway();

  it("deterministic dates only, ascending, within [from, today] and never older than 400 days", async () => {
    const now = today();
    const first = await g.getMemberVisits("demo-member-1001");
    expect(first.supported).toBe(true);
    if (!first.supported) return;
    expect(first.visits.length).toBeGreaterThan(100);
    expect(first.visits).toEqual([...first.visits].sort());
    expect(first.visits.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= now && d >= addDays(now, -400))).toBe(true);
    expect(await g.getMemberVisits("demo-member-1001")).toEqual(first);

    const recent = await g.getMemberVisits("demo-member-1001", addDays(now, -30));
    expect(recent).toEqual({ supported: true, visits: first.visits.filter((d) => d >= addDays(now, -30)) });
    // An older `from` is clamped to 400 days back.
    expect(await g.getMemberVisits("demo-member-1001", "2000-01-01")).toEqual(first);
  });

  it("frozen and expired members stop going; members without a membership have none; unknown → not_found", async () => {
    const now = today();
    const frozen = await g.getMemberVisits("demo-member-1002");
    expect(frozen.supported && frozen.visits.every((d) => d <= addDays(now, -4))).toBe(true);
    expect(await g.getMemberVisits("demo-member-1003")).toEqual({ supported: true, visits: [] });
    expect(await kindOf(g.getMemberVisits("nobody"))).toBe("not_found");
    expect(await kindOf(g.getMemberVisits("demo-member-1001", "ayer"))).toBe("invalid");
    expect(devVisitDates("TNT9999", "2026-01-01", "2026-12-13")).toEqual([]);
  });
});

describe("DevFakeTntGateway access demo denial scenarios", () => {
  it.each([
    ["photo_required", "Falta tu foto de socio. Acércate a recepción."],
    ["photo_expired", "Tu foto de socio venció. Acércate a recepción."],
    ["contract_required", "Falta firmar tu contrato. Acércate a recepción."],
  ] as const)("%s arrives as a denial with TNT's copy", async (scenario, reason) => {
    const fake = new DevFakeTntGateway();
    const start = 1_000_000;
    await fake.latestAccessEvent("demo-member-1001", scenario, start);
    const result = await fake.latestAccessEvent("demo-member-1001", scenario, start + DEV_ACCESS_EVENT_DELAY_MS);
    expect(result).toMatchObject({ supported: true, event: { outcome: "denied", reason } });
  });
});

describe("DevFakeTntGateway email sign-in", () => {
  const g = new DevFakeTntGateway();

  it("a demo member's email gets a challenge that verifies with the fake code", async () => {
    const c = await g.emailLoginChallenge(" Socia@Example.com ");
    expect(c).toMatchObject({ channel: "email", maskedDestination: "s***@example.com" });
    expect(await g.verifyLinkChallenge({ challengeId: c.challengeId, otp: "123456" })).toEqual({ memberId: "demo-member-1001" });
  });

  it("any other email gets the same answer, and its challenge never verifies", async () => {
    const c = await g.emailLoginChallenge("nadie@example.com");
    expect(Object.keys(c).sort()).toEqual(["challengeId", "channel", "expiresAt", "maskedDestination"]);
    expect(c.maskedDestination).toBe("n***@example.com");
    expect(await kindOf(g.verifyLinkChallenge({ challengeId: c.challengeId, otp: "123456" }))).toBe("otp_invalid");
  });
});
