import { describe, expect, it } from "vitest";
import { hasPhotoBytes, memberPhotoLine, photoInfoAt } from "./tntPhoto";

const TZ = "America/Lima";

describe("memberPhotoLine (TNT decides the status; the app only words it)", () => {
  it("current: valid until the expiry date, in the app time zone", () => {
    expect(memberPhotoLine({ status: "current", expiresAt: "2027-06-12T03:00:00.000Z", graceUntil: null }, TZ)).toEqual({
      text: "Vigente hasta el 11 jun 2027",
      tone: "success",
    });
    expect(memberPhotoLine({ status: "current", expiresAt: null, graceUntil: null }, TZ).text).toBe("Vigente");
  });

  it("expired: the date it expired and what to do, danger tone", () => {
    expect(memberPhotoLine({ status: "expired", expiresAt: "2026-11-02T15:00:00.000Z", graceUntil: null }, TZ)).toEqual({
      text: "Venció el 2 nov 2026. Actualízala en recepción para poder ingresar.",
      tone: "danger",
    });
    expect(memberPhotoLine({ status: "expired", expiresAt: "garbage", graceUntil: null }, TZ).text).toBe(
      "Tu foto venció. Actualízala en recepción para poder ingresar.",
    );
  });

  it("grace: why there is a deadline and until when, warning tone", () => {
    expect(memberPhotoLine({ status: "grace", expiresAt: "2026-11-02T15:00:00.000Z", graceUntil: "2027-01-10T17:00:00.000Z" }, TZ)).toEqual({
      text: "Tu foto venció. Tienes plazo hasta el 10 ene 2027 para renovarla en recepción.",
      tone: "warning",
    });
    const noPhoto = { status: "grace", expiresAt: null, graceUntil: "2027-01-10T17:00:00.000Z" } as const;
    expect(memberPhotoLine(noPhoto, TZ).text).toBe("Aún no tienes foto en TNT. Tienes plazo hasta el 10 ene 2027 para tomártela en recepción.");
    expect(hasPhotoBytes(noPhoto)).toBe(false);
  });

  it("missing: blocks entry like an expired photo (danger tone); no bytes to show", () => {
    const missing = { status: "missing", expiresAt: null, graceUntil: null } as const;
    expect(memberPhotoLine(missing, TZ)).toEqual({ text: "Aún no tienes foto en TNT. Tómatela en recepción para poder ingresar.", tone: "danger" });
    expect(hasPhotoBytes(missing)).toBe(false);
    expect(hasPhotoBytes({ status: "expired", expiresAt: null, graceUntil: null })).toBe(true);
  });
});

describe("photoInfoAt (a stale cached status never reads valid after its dates)", () => {
  const now = new Date("2026-12-12T15:00:00.000Z");

  it("current with a past expiry is expired", () => {
    const stale = { status: "current", expiresAt: "2026-12-10T15:00:00.000Z", graceUntil: null } as const;
    expect(photoInfoAt(stale, now)).toEqual({ ...stale, status: "expired" });
    expect(memberPhotoLine(photoInfoAt(stale, now), TZ).tone).toBe("danger");
  });

  it("current with a future or unknown expiry stays current", () => {
    const fresh = { status: "current", expiresAt: "2027-06-12T15:00:00.000Z", graceUntil: null } as const;
    expect(photoInfoAt(fresh, now)).toBe(fresh);
    const unknown = { status: "current", expiresAt: null, graceUntil: null } as const;
    expect(photoInfoAt(unknown, now)).toBe(unknown);
  });

  it("grace past its deadline: expired with a photo, missing without one", () => {
    expect(photoInfoAt({ status: "grace", expiresAt: "2026-10-01T15:00:00.000Z", graceUntil: "2026-12-01T15:00:00.000Z" }, now)).toEqual({
      status: "expired",
      expiresAt: "2026-10-01T15:00:00.000Z",
      graceUntil: null,
    });
    expect(photoInfoAt({ status: "grace", expiresAt: null, graceUntil: "2026-12-01T15:00:00.000Z" }, now)).toEqual({
      status: "missing",
      expiresAt: null,
      graceUntil: null,
    });
    const open = { status: "grace", expiresAt: null, graceUntil: "2027-01-10T17:00:00.000Z" } as const;
    expect(photoInfoAt(open, now)).toBe(open);
  });

  it("expired and missing are left as they are", () => {
    const expired = { status: "expired", expiresAt: "2026-11-02T15:00:00.000Z", graceUntil: null } as const;
    expect(photoInfoAt(expired, now)).toBe(expired);
    const missing = { status: "missing", expiresAt: null, graceUntil: null } as const;
    expect(photoInfoAt(missing, now)).toBe(missing);
  });
});
