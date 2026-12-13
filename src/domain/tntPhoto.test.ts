import { describe, expect, it } from "vitest";
import { hasPhotoBytes, memberPhotoLine } from "./tntPhoto";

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

  it("grace: until when, warning tone", () => {
    expect(memberPhotoLine({ status: "grace", expiresAt: "2026-11-02T15:00:00.000Z", graceUntil: "2027-01-10T17:00:00.000Z" }, TZ)).toEqual({
      text: "Tienes plazo hasta el 10 ene 2027 para actualizarla en recepción.",
      tone: "warning",
    });
  });

  it("missing: ask for it at the front desk; no bytes to show", () => {
    const missing = { status: "missing", expiresAt: null, graceUntil: null } as const;
    expect(memberPhotoLine(missing, TZ)).toEqual({ text: "Aún no tienes foto en TNT. Pídela en recepción para poder ingresar.", tone: "warning" });
    expect(hasPhotoBytes(missing)).toBe(false);
    expect(hasPhotoBytes({ status: "expired", expiresAt: null, graceUntil: null })).toBe(true);
  });
});
