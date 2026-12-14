/**
 * TNT Wrapped against a real Postgres (runs only with TEST_DATABASE_URL; the database is wiped).
 * Seeds one member's year (and data just outside it) with direct inserts and checks every
 * year-bounded aggregate of getWrapped, the Hoy banner window and that the partner slide only
 * names a current friend.
 */
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestUser, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;
/** Wednesday 2026-12-16, noon in Lima. */
const NOW = new Date("2026-12-16T17:00:00Z");

describe.skipIf(!TEST_URL)("TNT Wrapped (real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let wrapped: typeof import("@/server/wrapped/service");
  let domain: typeof import("@/domain/wrapped");

  let ana: string;
  let bea: string;
  let carl: string;
  let quiet: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    schema = await import("@/db/schema");
    wrapped = await import("@/server/wrapped/service");
    domain = await import("@/domain/wrapped");

    ana = await createTestUser("ana@example.com", "ana");
    bea = await createTestUser("bea@example.com", "bea");
    carl = await createTestUser("carl@example.com", "carl");
    quiet = await createTestUser("quiet@example.com", "quiet");

    const [squat, bench, treadmill] = await db
      .insert(schema.exercises)
      .values([
        { name: "Sentadilla", slug: "wrapped-sentadilla", type: "strength", muscleGroup: "legs" },
        { name: "Press de banca", slug: "wrapped-press-banca", type: "strength", muscleGroup: "chest" },
        { name: "Cinta", slug: "wrapped-cinta", type: "cardio", muscleGroup: "cardio", cardioType: "treadmill" },
      ])
      .returning();

    // Ana trains Monday, Wednesday and Friday since 2026-01-01.
    await db.insert(schema.routines).values({
      userId: ana,
      name: "Full body",
      active: true,
      activatedAt: new Date("2026-01-01T17:00:00Z"),
      days: [1, 3, 5].map((dayOfWeek) => ({ dayOfWeek, title: "Full body", exercises: [] })),
    });

    const [w1, w2, w3, old] = await db
      .insert(schema.workouts)
      .values([
        { userId: ana, performedOn: "2026-01-05" },
        { userId: ana, performedOn: "2026-01-07" },
        { userId: ana, performedOn: "2026-01-09" },
        { userId: ana, performedOn: "2025-12-29" },
      ])
      .returning();
    const set = (workoutId: string, exerciseId: string, setNumber: number, weightKg: number, reps: number) => ({ workoutId, exerciseId, setNumber, weightKg, reps });
    await db.insert(schema.strengthSets).values([
      set(w1!.id, squat!.id, 1, 100, 5),
      set(w1!.id, squat!.id, 2, 100, 5),
      set(w1!.id, squat!.id, 3, 100, 5),
      set(w1!.id, bench!.id, 1, 60, 10),
      set(w1!.id, bench!.id, 2, 60, 10),
      set(w2!.id, squat!.id, 1, 140, 3),
      set(w3!.id, bench!.id, 1, 60, 10),
      // Bodyweight set: counts as a set, adds no tonnage.
      set(w3!.id, squat!.id, 1, 0, 12),
      // Last year: never in the 2026 Wrapped (not even as the heaviest lift).
      set(old!.id, squat!.id, 1, 200, 1),
    ]);
    await db.insert(schema.cardioLogs).values({ workoutId: w2!.id, exerciseId: treadmill!.id, durationMin: 30 });

    await db.insert(schema.achievements).values([
      { userId: ana, code: `pr_weight:${squat!.id}:140`, title: "Récord", xp: 25, workoutId: w2!.id, unlockedAt: new Date("2026-01-07T15:00:00Z") },
      { userId: ana, code: `pr_weight:${squat!.id}:200`, title: "Récord", xp: 25, workoutId: old!.id, unlockedAt: new Date("2025-12-29T15:00:00Z") },
    ]);

    // March has the most visits (one full week meets the default goal of 3); 2025 stays out.
    await db
      .insert(schema.gymVisits)
      .values(["2026-03-02", "2026-03-03", "2026-03-04", "2026-04-01", "2025-12-31"].map((visitDate) => ({ userId: ana, visitDate })));

    await db.insert(schema.athleteProfile).values({ userId: ana, name: "Ana", targetWeightKg: 76 });
    await db.insert(schema.bodyWeightLogs).values([
      { userId: ana, measuredOn: "2025-12-20", weightKg: 85 },
      { userId: ana, measuredOn: "2026-01-10", weightKg: 82 },
      { userId: ana, measuredOn: "2026-06-01", weightKg: 79 },
      { userId: ana, measuredOn: "2026-12-01", weightKg: 76 },
    ]);

    // Bea is a friend (2 sessions together); Carl is not (3 sessions): Bea is the partner.
    await db.insert(schema.friendships).values({ requesterId: ana, addresseeId: bea, status: "accepted", respondedAt: new Date("2026-01-02T12:00:00Z") });
    const invite = (inviteeId: string, sessionDate: string, together: boolean) => ({
      inviterId: ana,
      inviteeId,
      sessionDate,
      sessionTime: "19:00",
      status: "accepted" as const,
      respondedAt: new Date(`${sessionDate}T12:00:00Z`),
      duoAwardedAt: together ? new Date(`${sessionDate}T23:00:00Z`) : null,
    });
    await db
      .insert(schema.trainingInvites)
      .values([
        invite(bea, "2026-02-10", true),
        invite(bea, "2026-02-12", true),
        invite(bea, "2026-02-14", false),
        invite(bea, "2025-11-10", true),
        invite(carl, "2026-03-10", true),
        invite(carl, "2026-03-11", true),
        invite(carl, "2026-03-12", true),
      ]);
  });

  afterAll(async () => {
    vi.useRealTimers();
    await closeDb?.();
  });

  beforeEach(() => {
    vi.stubEnv("APP_TIMEZONE", "America/Lima");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  it("aggregates only the member's own year", async () => {
    const data = await wrapped.getWrapped(ana, 2026);
    expect(data.year).toBe(2026);
    expect(data.training).toEqual({ days: 3, sets: 8, tonnageKg: 1500 + 1200 + 420 + 600, cardioMinutes: 30 });
    expect(data.favoriteExercise).toEqual({ name: "Sentadilla", sets: 5 });
    expect(data.topMuscleGroup).toEqual({ group: "legs", sets: 5 });
    expect(data.records).toEqual({ count: 1, heaviest: { exerciseName: "Sentadilla", weightKg: 140, reps: 3 } });
    expect(data.visits).toEqual({ total: 4, bestMonth: { month: 3, visits: 3 }, bestStreakWeeks: 1 });
    expect(data.body).toEqual({ startKg: 82, endKg: 76, weighIns: 3, targetKg: 76 });
    expect(data.bestTrainingStreak).toBe(3);
    expect(data.partner).toEqual({ name: "bea", sessions: 2 });
  });

  it("counts the XP earned in the year: sets, cardio, achievements and visits", async () => {
    const data = await wrapped.getWrapped(ana, 2026);
    // Strength 3 × 50 + 3 × 60 + 42 + 12 (bodyweight reps), treadmill 30, the 2026 record 25, 4 visits × 10.
    expect(data.xp.earned).toBe(150 + 180 + 42 + 12 + 30 + 25 + 40);
    expect(data.xp.level).toBeGreaterThan(0);
  });

  it("builds the slides, with the target weight reached", async () => {
    const data = await wrapped.getWrapped(ana, 2026);
    const slides = domain.buildWrappedSlides(data, "TNT Deluxe");
    expect(slides.map((s) => s.id)).toEqual(["intro", "visits", "training", "tonnage", "favorites", "records", "body", "streaks", "social", "summary"]);
    expect(slides.find((s) => s.id === "body")!.title).toBe("Llegaste a tu peso meta");
    expect(slides.find((s) => s.id === "social")!.title).toBe("Entrenaste 2 veces con bea");
  });

  it("is empty for a member without activity, and never shows someone else's data", async () => {
    const data = await wrapped.getWrapped(quiet, 2026);
    expect(domain.hasWrappedActivity(data)).toBe(false);
    expect(data.training.days).toBe(0);
    expect(data.records).toEqual({ count: 0, heaviest: null });
    expect(data.body).toBeNull();
    expect(data.partner).toBeNull();
    expect(domain.buildWrappedSlides(data, "TNT Deluxe")).toEqual([]);
  });

  it("shows the Hoy banner only in the window, from 2027 on, and with activity", async () => {
    // Launch rule: 2026 (the app's launch year) and earlier never open, even with activity.
    expect(await wrapped.getWrappedBanner(ana, "2026-12-16")).toBeNull();
    expect(await wrapped.getWrappedBanner(ana, "2026-01-10")).toBeNull();
    // A 2027 visit opens the 2027 Wrapped in its window only.
    await db.insert(schema.gymVisits).values({ userId: ana, visitDate: "2027-03-10" });
    expect(await wrapped.getWrappedBanner(ana, "2027-12-16")).toEqual({ year: 2027 });
    expect(await wrapped.getWrappedBanner(ana, "2028-01-31")).toEqual({ year: 2027 });
    expect(await wrapped.getWrappedBanner(ana, "2027-11-30")).toBeNull();
    expect(await wrapped.getWrappedBanner(ana, "2028-02-01")).toBeNull();
    expect(await wrapped.getWrappedBanner(quiet, "2027-12-16")).toBeNull();
  });
});
