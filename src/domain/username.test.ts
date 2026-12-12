import { describe, expect, it } from "vitest";
import {
  normalizeUsername,
  usernameBase,
  usernameCandidates,
  usernameChangeWaitDays,
  validateDisplayName,
  validateUsername,
} from "./username";

describe("validateUsername", () => {
  it("accepts 3–20 characters of a-z, 0-9, dot and underscore, lowercased", () => {
    expect(validateUsername("ana")).toEqual({ ok: true, username: "ana" });
    expect(validateUsername("  @Ana.Lopez_92 ")).toEqual({ ok: true, username: "ana.lopez_92" });
    expect(validateUsername("a".repeat(20)).ok).toBe(true);
  });

  it("rejects too short, too long and invalid characters", () => {
    expect(validateUsername("ab").ok).toBe(false);
    expect(validateUsername("a".repeat(21)).ok).toBe(false);
    expect(validateUsername("josé").ok).toBe(false);
    expect(validateUsername("ana lopez").ok).toBe(false);
    expect(validateUsername("ana-lopez").ok).toBe(false);
    expect(validateUsername("ana@mail").ok).toBe(false);
  });

  it("rejects leading/trailing or repeated separators", () => {
    expect(validateUsername(".ana").ok).toBe(false);
    expect(validateUsername("ana_").ok).toBe(false);
    expect(validateUsername("ana..lopez").ok).toBe(false);
    expect(validateUsername("ana__lopez").ok).toBe(false);
  });

  it("blocks reserved words (routes and staff roles), case-insensitively", () => {
    for (const word of ["admin", "ADMIN", "agregar", "amigos", "notificaciones", "perfil", "soporte", "jamgym"]) {
      const result = validateUsername(word);
      expect(result.ok, word).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/reservado/);
    }
  });

  it("normalizes case so lookups are case-insensitive", () => {
    expect(normalizeUsername("@@MiUsuario")).toBe("miusuario");
  });
});

describe("generated usernames", () => {
  it("derives the base from the display name without accents or symbols", () => {
    expect(usernameBase("José Pérez")).toBe("joseperez");
    expect(usernameBase("Ñandú García-López")).toBe("nandugarcialopez".slice(0, 15));
  });

  it("falls back to 'atleta' without a usable name (never the email)", () => {
    expect(usernameBase(null)).toBe("atleta");
    expect(usernameBase("  ")).toBe("atleta");
    expect(usernameBase("Al")).toBe("atleta");
    expect(usernameBase("Admin")).toBe("atleta");
  });

  it("offers the base first, then numbered variants, all valid", () => {
    const list = usernameCandidates("joseperez", 6, () => 0.5);
    expect(list.slice(0, 4)).toEqual(["joseperez", "joseperez2", "joseperez3", "joseperez4"]);
    for (const c of list) expect(validateUsername(c).ok, c).toBe(true);
    const generic = usernameCandidates("atleta", 3, () => 0.25);
    expect(generic.every((c) => /^atleta\d{4}$/.test(c))).toBe(true);
  });

  it("keeps long bases within the limit", () => {
    for (const c of usernameCandidates(usernameBase("Maximiliano Bartolomé Fernández"), 8)) {
      expect(c.length).toBeLessThanOrEqual(20);
      expect(validateUsername(c).ok).toBe(true);
    }
  });
});

describe("username change rate limit", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  it("allows the first change and after 30 days", () => {
    expect(usernameChangeWaitDays(null, now)).toBe(0);
    expect(usernameChangeWaitDays(new Date("2026-11-12T12:00:00Z"), now)).toBe(0);
  });
  it("counts the days left otherwise", () => {
    expect(usernameChangeWaitDays(new Date("2026-12-11T12:00:00Z"), now)).toBe(29);
    expect(usernameChangeWaitDays(new Date("2026-12-12T11:00:00Z"), now)).toBe(30);
  });
});

describe("validateDisplayName", () => {
  it("trims and collapses spaces; 1–40 characters", () => {
    expect(validateDisplayName("  Ana   López ")).toEqual({ ok: true, name: "Ana López" });
    expect(validateDisplayName("").ok).toBe(false);
    expect(validateDisplayName("x".repeat(41)).ok).toBe(false);
  });
});
