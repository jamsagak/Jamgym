import { describe, expect, it } from "vitest";
import { DOCUMENT_TYPES } from "@/domain/tntLink";
import { DevFakeTntGateway } from "./devFakeGateway";
import { isTntError } from "./port";

const kindOf = (promise: Promise<unknown>) => promise.then(() => "ok", (e: unknown) => (isTntError(e) ? e.kind : "other"));

describe("DevFakeTntGateway follows the contract", () => {
  const g = new DevFakeTntGateway();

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
});
