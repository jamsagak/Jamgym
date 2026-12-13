/**
 * Support and housekeeping rules against a real Postgres (runs only with TEST_DATABASE_URL;
 * the database is wiped): the admin-only "Desvincular socio" (audited, append-only log),
 * the expiry of trainer routines queued for members who never linked, and the rate limit
 * of the APP_PASSWORD fallback sign-in. No network calls (nothing here asks TNT).
 */
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RoutineDay } from "@/db/schema";
import { createTestUser, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_URL)("support tools (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let links: typeof import("@/server/tnt/links");
  let assignments: typeof import("@/server/trainer/assignments");
  let passwordLogin: typeof import("@/server/auth/passwordLogin");

  const admin = { id: "", isAdmin: true };
  const member = { id: "", isAdmin: false };
  let trainerId = "";
  let formerTrainerId = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    schema = await import("@/db/schema");
    links = await import("@/server/tnt/links");
    assignments = await import("@/server/trainer/assignments");
    passwordLogin = await import("@/server/auth/passwordLogin");
  });

  beforeEach(async () => {
    await truncateTables();
    admin.id = await createTestUser("admin@example.com", "admin.tnt");
    member.id = await createTestUser("ana@example.com", "ana");
    trainerId = await createTestUser("coach@example.com", "coach");
    formerTrainerId = await createTestUser("former@example.com", "former");
  });

  afterAll(async () => {
    await closeDb?.();
  });

  describe("admin unlink", () => {
    beforeEach(async () => {
      await db.insert(schema.tntMemberLinks).values({ userId: member.id, tntMemberId: "m-ana", memberCode: "TNT0001", method: "email" });
      await db.insert(schema.tntMembershipCache).values({
        userId: member.id,
        tntMemberId: "m-ana",
        summary: { member: { id: "m-ana", code: "TNT0001", displayName: "Ana", status: "active" }, homeGym: null, membership: { isCurrent: true, current: null, scheduled: null }, freeze: null },
        fetchedAt: new Date(),
      });
    });

    it("finds the account by email or member code, ends the link with an audit row, and allows linking again", async () => {
      expect(await links.findLinkedAccountForAdmin(admin, "ANA@example.com")).toMatchObject({ userId: member.id, memberCode: "TNT0001" });
      expect(await links.findLinkedAccountForAdmin(admin, " tnt0001 ")).toMatchObject({ userId: member.id, email: "ana@example.com" });
      expect(await links.findLinkedAccountForAdmin(admin, "nadie@example.com")).toBeNull();
      await expect(links.findLinkedAccountForAdmin(admin, "no es válido!")).rejects.toThrow(/email válido o un código/);

      const at = new Date("2026-12-13T15:00:00Z");
      await links.adminUnlinkTnt(admin, member.id, at);
      expect(await links.getActiveLink(member.id)).toBeNull();
      expect(await db.select().from(schema.tntMembershipCache)).toEqual([]);
      // History kept, and the audit row names who did it to whom, with ids and the code only.
      expect(await db.select().from(schema.tntMemberLinks)).toMatchObject([{ userId: member.id, revokedAt: at }]);
      expect(await db.select().from(schema.adminAuditLog)).toEqual([
        {
          id: expect.any(String),
          actorUserId: admin.id,
          targetUserId: member.id,
          action: "tnt_unlink",
          details: { tntMemberId: "m-ana", memberCode: "TNT0001" },
          at,
        },
      ]);
      expect(await links.findLinkedAccountForAdmin(admin, "TNT0001")).toBeNull();
      await expect(links.adminUnlinkTnt(admin, member.id)).rejects.toThrow(/no tiene una membresía vinculada/);

      // The member can link again (to the right membership).
      await links.createLink(member.id, { id: "m-ana-2", code: "TNT0002" }, "otp");
      expect(await links.getActiveLink(member.id)).toMatchObject({ tntMemberId: "m-ana-2" });
    });

    it("is for admins only, and the audit log cannot be changed or deleted", async () => {
      await expect(links.findLinkedAccountForAdmin(member, "TNT0001")).rejects.toThrow(/Solo un administrador/);
      await expect(links.adminUnlinkTnt(member, member.id)).rejects.toThrow(/Solo un administrador/);
      await expect(links.adminUnlinkTnt(admin, "not-a-uuid")).rejects.toThrow(/no tiene una membresía/);
      expect(await links.getActiveLink(member.id)).not.toBeNull();
      expect(await db.select().from(schema.adminAuditLog)).toEqual([]);

      await links.adminUnlinkTnt(admin, member.id);
      await expect(db.update(schema.adminAuditLog).set({ action: "tnt_unlink" })).rejects.toThrow();
      await expect(db.delete(schema.adminAuditLog)).rejects.toThrow();
      await expect(db.execute(sql`truncate table admin_audit_log`)).rejects.toThrow();
      expect(await db.select().from(schema.adminAuditLog)).toHaveLength(1);
    });

    it("the member-facing message points to reception, not to a Perfil option", async () => {
      await expect(links.createLink(member.id, { id: "m-other", code: "TNT0009" }, "otp")).rejects.toThrow(/Acércate a recepción/);
    });
  });

  describe("queued trainer routines", () => {
    const days: RoutineDay[] = [{ dayOfWeek: 1, title: "Cuerpo completo", exercises: [] }];
    const DAY = 86_400_000;

    async function queue(trainerUserId: string, name: string, createdAt: Date): Promise<string> {
      const [row] = await db
        .insert(schema.pendingTrainerRoutines)
        .values({ tntMemberId: "m-ana", trainerUserId, name, days, createdAt })
        .returning({ id: schema.pendingTrainerRoutines.id });
      return row!.id;
    }

    beforeEach(async () => {
      await db.insert(schema.trainerProfiles).values([
        { userId: trainerId, source: "admin" },
        { userId: formerTrainerId, source: "admin", revokedAt: new Date() },
      ]);
    });

    it("delivers fresh ones and marks as expired (kept) the ones older than 30 days or from a trainer who lost the role", async () => {
      const now = new Date();
      const fresh = await queue(trainerId, "Fresca", new Date(now.getTime() - 29 * DAY));
      const old = await queue(trainerId, "Vieja", new Date(now.getTime() - (assignments.PENDING_ROUTINE_TTL_DAYS + 1) * DAY));
      const orphan = await queue(formerTrainerId, "Sin entrenador", new Date(now.getTime() - DAY));

      expect(await assignments.deliverPendingRoutines(db, member.id, "m-ana", now)).toBe(1);
      const rows = await db.select().from(schema.pendingTrainerRoutines);
      const byId = new Map(rows.map((r) => [r.id, r]));
      expect(byId.get(fresh)).toMatchObject({ deliveredAt: now, expiredAt: null });
      expect(byId.get(old)).toMatchObject({ deliveredAt: null, expiredAt: now });
      expect(byId.get(orphan)).toMatchObject({ deliveredAt: null, expiredAt: now });
      const proposals = await db.select().from(schema.routines).where(eq(schema.routines.userId, member.id));
      expect(proposals.map((r) => [r.name, r.status])).toEqual([["Fresca", "proposed"]]);

      // Delivering again changes nothing (expired rows are never delivered later).
      expect(await assignments.deliverPendingRoutines(db, member.id, "m-ana", new Date(now.getTime() + DAY))).toBe(0);
    });
  });

  describe("password fallback rate limit", () => {
    it("allows 10 attempts per IP in 15 minutes, separately per IP, and caps everyone together", async () => {
      const now = new Date("2026-12-13T12:00:00Z");
      for (let i = 0; i < passwordLogin.PASSWORD_LOGIN_PER_IP.limit; i++) {
        expect(await passwordLogin.allowPasswordAttempt("203.0.113.7", now)).toBe(true);
      }
      expect(await passwordLogin.allowPasswordAttempt("203.0.113.7", now)).toBe(false);
      expect(await passwordLogin.allowPasswordAttempt("198.51.100.4", now)).toBe(true);
      // After the window the IP may try again.
      expect(await passwordLogin.allowPasswordAttempt("203.0.113.7", new Date(now.getTime() + 15 * 60_000 + 1000))).toBe(true);

      // Many addresses together hit the global cap.
      const later = new Date(now.getTime() + 20 * 60_000);
      let allowed = 0;
      for (let i = 0; i < passwordLogin.PASSWORD_LOGIN_GLOBAL.limit + 5; i++) {
        if (await passwordLogin.allowPasswordAttempt(`192.0.2.${i}`, later)) allowed++;
      }
      expect(allowed).toBeLessThanOrEqual(passwordLogin.PASSWORD_LOGIN_GLOBAL.limit);
      expect(await passwordLogin.allowPasswordAttempt(null, later)).toBe(false);
      // The table never holds an IP.
      const buckets = await db.select({ bucket: schema.rateLimitEvents.bucket }).from(schema.rateLimitEvents);
      expect(buckets.some((b) => b.bucket.includes("203.0.113.7"))).toBe(false);
    });
  });
});
