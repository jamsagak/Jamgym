/**
 * Body weight has one source of truth, the weigh-in history: onboarding, the Perfil form and
 * the coach write weigh-ins, every reader shows the latest one, and migration 0019 backfills
 * people who only had a profile weight. Runs only with TEST_DATABASE_URL; the database is wiped.
 */
import { readFileSync } from "node:fs";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestUser, truncateTables } from "./helpers";
import type { OnboardingInput } from "@/server/schemas";

const TEST_URL = process.env.TEST_DATABASE_URL;

const ANSWERS: OnboardingInput = {
  name: "Ana",
  birthYear: 1990,
  sex: "female",
  heightCm: 165,
  bodyweightKg: 72,
  bodyFatPct: null,
  activityLevel: "moderate",
  goal: "fat_loss",
  experience: "beginner",
  trainingDays: [1, 3, 5],
  sessionMinutes: 45,
  equipmentAccess: "full_gym",
  injuries: "",
};

describe.skipIf(!TEST_URL)("body weight source of truth (real database)", () => {
  let db: ReturnType<typeof import("@/db/client").getDb>;
  let schema: typeof import("@/db/schema");
  let orm: typeof import("drizzle-orm");
  let onboarding: typeof import("@/server/onboarding/service");
  let athlete: typeof import("@/server/athlete/service");
  let body: typeof import("@/server/body/service");
  let today: () => string;
  let closeDb: () => Promise<void>;
  let uid = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    schema = await import("@/db/schema");
    orm = await import("drizzle-orm");
    onboarding = await import("@/server/onboarding/service");
    athlete = await import("@/server/athlete/service");
    body = await import("@/server/body/service");
    today = (await import("@/server/clock")).today;
  });

  beforeEach(async () => {
    await truncateTables();
    uid = await createTestUser("weight@example.com");
  });

  afterAll(async () => {
    await closeDb?.();
  });

  const logsOf = (userId: string) =>
    db
      .select({ measuredOn: schema.bodyWeightLogs.measuredOn, weightKg: schema.bodyWeightLogs.weightKg, source: schema.bodyWeightLogs.source })
      .from(schema.bodyWeightLogs)
      .where(orm.eq(schema.bodyWeightLogs.userId, userId))
      .orderBy(schema.bodyWeightLogs.measuredOn, schema.bodyWeightLogs.createdAt);

  it("onboarding records the questionnaire weight as today's weigh-in", async () => {
    const result = await onboarding.completeOnboarding(uid, ANSWERS);
    expect(result.profile.bodyweightKg).toBe(72);
    expect(await logsOf(uid)).toEqual([{ measuredOn: today(), weightKg: 72, source: "manual" }]);

    const overview = await body.getBodyOverview(uid);
    expect(overview.trend?.latestKg).toBe(72);
    expect((await athlete.getProfile(uid)).bodyweightKg).toBe(72);

    // Repeating the questionnaire with the same weight adds nothing.
    await onboarding.completeOnboarding(uid, ANSWERS);
    expect(await logsOf(uid)).toHaveLength(1);
  });

  it("a Perfil weight edit becomes today's weigh-in, corrected in place on the same day", async () => {
    await body.logBodyWeight(uid, { weightKg: 80.9, measuredOn: "2026-01-10" });
    await athlete.updateProfile(uid, { bodyweightKg: 79.5 });
    await athlete.updateProfile(uid, { bodyweightKg: 79 });
    expect(await logsOf(uid)).toEqual([
      { measuredOn: "2026-01-10", weightKg: 80.9, source: "manual" },
      { measuredOn: today(), weightKg: 79, source: "manual" },
    ]);
    expect((await athlete.getProfile(uid)).bodyweightKg).toBe(79);

    // Saving the form again without touching the weight adds no weigh-in.
    await athlete.updateProfile(uid, { bodyweightKg: 79, name: "Ana" });
    expect(await logsOf(uid)).toHaveLength(2);
  });

  it("readers use the latest weigh-in even when the profile copy drifted", async () => {
    await onboarding.completeOnboarding(uid, ANSWERS);
    await body.logBodyWeight(uid, { weightKg: 70.4 });
    // A stale copy, as profiles edited before the weigh-in history was authoritative.
    await db.update(schema.athleteProfile).set({ bodyweightKg: 75 }).where(orm.eq(schema.athleteProfile.userId, uid));

    expect((await athlete.getProfile(uid)).bodyweightKg).toBe(70.4);
    const summary = await athlete.getAthleteSummary(uid);
    expect(summary.profile.bodyweightKg).toBe(70.4);
    expect(summary.guidelines.missing).not.toContain("bodyweightKg");
  });

  it("a weigh-in typo can be corrected or deleted; the profile follows the latest one (BHC-03)", async () => {
    await body.logBodyWeight(uid, { weightKg: 80, measuredOn: "2026-01-10" });
    // 118 kg typed instead of 81 kg.
    const wrong = await body.logBodyWeight(uid, { weightKg: 118, measuredOn: "2026-01-12" });
    expect((await athlete.getProfile(uid)).bodyweightKg).toBe(118);

    await body.updateBodyWeight(uid, { id: wrong.id, weightKg: 81, measuredOn: "2026-01-12" });
    expect((await athlete.getProfile(uid)).bodyweightKg).toBe(81);
    expect(await logsOf(uid)).toEqual([
      { measuredOn: "2026-01-10", weightKg: 80, source: "manual" },
      { measuredOn: "2026-01-12", weightKg: 81, source: "manual" },
    ]);

    // Another person's weigh-in is never touched.
    const other = await createTestUser("other-weight@example.com");
    await expect(body.updateBodyWeight(other, { id: wrong.id, weightKg: 60, measuredOn: "2026-01-12" })).rejects.toThrow(/ya no existe/);
    expect(await body.deleteBodyWeight(other, wrong.id)).toBe(false);

    expect((await body.getBodyOverview(uid)).canDeleteWeighIn).toBe(true);
    expect(await body.deleteBodyWeight(uid, wrong.id)).toBe(true);
    expect((await athlete.getProfile(uid)).bodyweightKg).toBe(80);
    expect(await body.deleteBodyWeight(uid, wrong.id)).toBe(false);

    // The last weigh-in stays: the plan needs a body weight (the page hides "Borrar registro").
    expect((await body.getBodyOverview(uid)).canDeleteWeighIn).toBe(false);
    const [last] = await db.select({ id: schema.bodyWeightLogs.id }).from(schema.bodyWeightLogs).where(orm.eq(schema.bodyWeightLogs.userId, uid));
    await expect(body.deleteBodyWeight(uid, last!.id)).rejects.toThrow(/único registro/);
    await expect(body.updateBodyWeight(uid, { id: last!.id, weightKg: 80, measuredOn: "2999-01-01" })).rejects.toThrow(/futuro/);
  });

  it("falls back to the profile weight when there is no weigh-in", async () => {
    await db.insert(schema.athleteProfile).values({ userId: uid, bodyweightKg: 68 });
    expect((await athlete.getProfile(uid)).bodyweightKg).toBe(68);
  });

  it("migration 0019 backfills one weigh-in per profile without history and resyncs drifted profiles (rerun-safe)", async () => {
    const other = await createTestUser("history@example.com");
    const empty = await createTestUser("noweight@example.com");
    // Finished onboarding at 03:00 UTC on Jan 5 = Jan 4 in Lima.
    await db.insert(schema.athleteProfile).values([
      { userId: uid, bodyweightKg: 72.5, onboardingCompletedAt: new Date("2026-01-05T03:00:00Z") },
      { userId: other, bodyweightKg: 75 },
      { userId: empty },
    ]);
    await db.insert(schema.bodyWeightLogs).values([
      { userId: other, measuredOn: "2026-02-01", weightKg: 81 },
      { userId: other, measuredOn: "2026-03-01", weightKg: 80.9 },
    ]);

    const statements = readFileSync("./drizzle/0019_weigh_in_source_of_truth.sql", "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    const run = async () => {
      for (const statement of statements) await db.execute(orm.sql.raw(statement));
    };
    await run();
    await run();

    expect(await logsOf(uid)).toEqual([{ measuredOn: "2026-01-04", weightKg: 72.5, source: "manual" }]);
    expect(await logsOf(other)).toHaveLength(2);
    expect(await logsOf(empty)).toEqual([]);
    const profiles = await db
      .select({ userId: schema.athleteProfile.userId, kg: schema.athleteProfile.bodyweightKg })
      .from(schema.athleteProfile);
    const kgOf = (id: string) => profiles.find((p) => p.userId === id)?.kg;
    expect(kgOf(uid)).toBe(72.5);
    expect(kgOf(other)).toBe(80.9);
    expect(kgOf(empty)).toBeNull();
  });
});
