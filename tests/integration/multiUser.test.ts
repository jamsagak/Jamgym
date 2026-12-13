/**
 * Multi-user isolation against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped). User B must never read or change user A's workouts, routines,
 * profile, achievements, chat or custom exercises — through the services the server
 * actions use or through the coach tools. Also covers owner linking, invitations,
 * the coach's daily limit and encrypted OAuth tokens.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestUser, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_URL)("multi-user isolation (services + coach tools, real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let exercises: typeof import("@/server/exercises/service");
  let workouts: typeof import("@/server/workouts/service");
  let routines: typeof import("@/server/routines/service");
  let athlete: typeof import("@/server/athlete/service");
  let gamification: typeof import("@/server/gamification/service");
  let training: typeof import("@/server/training/service");
  let chat: typeof import("@/server/coach/chatRepository");
  let usage: typeof import("@/server/coach/usage");
  let users: typeof import("@/server/users/service");
  let tokens: typeof import("@/server/users/oauthTokens");
  let createCoachTools: typeof import("@/ai/tools").createCoachTools;

  let a = "";
  let b = "";
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    await (await import("@/db/seed")).seed();
    a = await createTestUser("athlete.a@example.com");
    b = await createTestUser("athlete.b@example.com");

    exercises = await import("@/server/exercises/service");
    workouts = await import("@/server/workouts/service");
    routines = await import("@/server/routines/service");
    athlete = await import("@/server/athlete/service");
    gamification = await import("@/server/gamification/service");
    training = await import("@/server/training/service");
    chat = await import("@/server/coach/chatRepository");
    usage = await import("@/server/coach/usage");
    users = await import("@/server/users/service");
    tokens = await import("@/server/users/oauthTokens");
    createCoachTools = (await import("@/ai/tools")).createCoachTools;

    // User A: profile, a custom exercise, a routine, workouts (→ achievements) and chat.
    const [bench] = await exercises.findExercises(a, "press de banca");
    ids.bench = bench!.id;
    const custom = await exercises.createExercise(a, { name: "Remo secreto de A", type: "strength", muscleGroup: "back" }, "manual");
    ids.custom = custom.exercise.id;
    await athlete.updateProfile(a, { name: "Atleta A", coachNotes: "Notas privadas de A" });
    await routines.createRoutine(a, {
      name: "Rutina de A",
      days: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        dayOfWeek,
        title: "Día A",
        exercises: [{ exerciseId: ids.custom!, sets: 3, repMin: 8, repMax: 12 }],
      })),
    });
    const logged = await workouts.logWorkout(a, {
      strength: [
        { exerciseId: ids.bench!, sets: [{ weightKg: 40, reps: 10 }] },
        { exerciseId: ids.custom!, sets: [{ weightKg: 20, reps: 10 }] },
      ],
    });
    ids.workoutA = logged.workoutId;
    await chat.saveChatMessage(a, "user", "Mensaje privado de A");
  });

  afterEach(() => vi.unstubAllEnvs());

  afterAll(async () => {
    await closeDb?.();
  });

  it("a new user starts empty, with onboarding pending", async () => {
    const summary = await athlete.getAthleteSummary(b);
    expect(summary.profile.onboardingCompleted).toBe(false);
    expect(summary.profile.name).toBe("");
    expect(summary.profile.coachNotes).toBe("");
    expect(summary.totalWorkouts).toBe(0);
    expect(summary.lastSession).toBeNull();
    expect(summary.activeRoutine).toBeNull();
    expect(summary.player.xp).toBe(0);
    expect(await gamification.listAchievements(b)).toEqual([]);
    expect(await chat.getRecentChatMessages(b)).toEqual([]);
    expect(await routines.getActiveRoutine(b)).toBeNull();
    // A still sees everything.
    expect((await athlete.getAthleteSummary(a)).totalWorkouts).toBe(1);
    expect((await gamification.listAchievements(a)).length).toBeGreaterThan(0);
  });

  it("custom exercises are private; the global library is shared", async () => {
    const visibleToB = (await exercises.listExercises(b)).map((e) => e.id);
    expect(visibleToB).toContain(ids.bench);
    expect(visibleToB).not.toContain(ids.custom);
    expect(await exercises.getExercise(b, ids.custom!)).toBeNull();
    expect((await exercises.findExercises(b, "Remo secreto de A")).map((e) => e.id)).not.toContain(ids.custom);
    await expect(exercises.getExerciseGuide(b, ids.custom!)).rejects.toThrow(/No encontré/);
    await expect(exercises.updateExerciseGuide(b, { exerciseId: ids.custom!, tips: ["hack"] })).rejects.toThrow();
    // Non-admins cannot rewrite the shared library's guides; admins can.
    await expect(exercises.updateExerciseGuide(b, { exerciseId: ids.bench!, tips: ["hack"] })).rejects.toThrow(/compartida/);
    const edited = await exercises.updateExerciseGuide(a, { exerciseId: ids.bench!, tips: ["Escápulas atrás."] }, { canEditGlobal: true });
    expect(edited.tips).toEqual(["Escápulas atrás."]);
    // Through the coach, an admin's shared-library edit needs their explicit confirmation (BHC-10).
    const coach = { canEditGlobal: true, confirmGlobal: true };
    await expect(exercises.updateExerciseGuide(a, { exerciseId: ids.bench!, tips: ["Sin confirmar."] }, coach)).rejects.toThrow(/todos los socios/);
    expect((await exercises.getExerciseGuide(a, ids.bench!)).tips).toEqual(["Escápulas atrás."]);
    const confirmed = await exercises.updateExerciseGuide(a, { exerciseId: ids.bench!, tips: ["Pies firmes."], confirmGlobalEdit: true }, coach);
    expect(confirmed.tips).toEqual(["Pies firmes."]);
    // Their own exercises need no confirmation.
    expect((await exercises.updateExerciseGuide(a, { exerciseId: ids.custom!, tips: ["Codos pegados."] }, coach)).tips).toEqual(["Codos pegados."]);

    // Both users can create an exercise with the same name: two rows, one each.
    const mine = await exercises.createExercise(b, { name: "Remo secreto de A", type: "strength", muscleGroup: "back" }, "manual");
    expect(mine.alreadyExisted).toBe(false);
    expect(mine.exercise.id).not.toBe(ids.custom);
    expect(mine.exercise.ownerUserId).toBe(b);
    // A global name is reused, not duplicated.
    const global = await exercises.createExercise(b, { name: "Press de banca", type: "strength", muscleGroup: "chest" }, "manual");
    expect(global).toMatchObject({ alreadyExisted: true, exercise: { id: ids.bench } });
  });

  it("B cannot log, plan or read history with A's exercise", async () => {
    await expect(
      workouts.logWorkout(b, { strength: [{ exerciseId: ids.custom!, sets: [{ weightKg: 10, reps: 10 }] }] }),
    ).rejects.toThrow(/No existe el ejercicio/);
    await expect(workouts.getExerciseHistory(b, ids.custom!)).rejects.toThrow();
    await expect(
      routines.createRoutine(b, {
        name: "Robada",
        days: [{ dayOfWeek: 1, title: "x", exercises: [{ exerciseId: ids.custom!, sets: 3, repMin: 8, repMax: 12 }] }],
      }),
    ).rejects.toThrow(/no existen/);
    // History of a shared exercise only shows the caller's own sessions.
    const history = await workouts.getExerciseHistory(b, ids.bench!);
    expect(history.sessions).toEqual([]);
    const rec = await (await import("@/server/progression/service")).getRecommendation(b, ids.bench!);
    expect(rec.lastSession).toBeNull();
  });

  it("B cannot read, append to, finish or undo A's workouts", async () => {
    await expect(training.getSessionSummary(b, ids.workoutA!)).rejects.toThrow(/ya no existe/);
    await expect(training.finishWorkoutSession(b, { workoutId: ids.workoutA!, notes: "hack" })).rejects.toThrow(/ya no existe/);
    await expect(
      workouts.logSessionExercise(b, {
        workoutId: ids.workoutA!,
        strength: { exerciseId: ids.bench!, sets: [{ weightKg: 10, reps: 10 }] },
      }),
    ).rejects.toThrow(/ya no existe/);
    expect(await workouts.deleteLastWorkout(b)).toBeNull();

    const summaryA = await training.getSessionSummary(a, ids.workoutA!);
    expect(summaryA.totalSets).toBe(2);
    expect(summaryA.notes).toBe("");
  });

  it("routines, cycles and profiles are per user", async () => {
    await expect(routines.saveRoutineDay(b, { dayOfWeek: 1, title: "x", exercises: [] })).rejects.toThrow();
    await expect(routines.restartCycle(b)).rejects.toThrow(/No hay una rutina activa/);
    await expect(
      routines.editRoutineDay(b, { dayOfWeek: 1, operation: "rename", title: "Hackeado" }),
    ).rejects.toThrow(/No hay una rutina activa/);

    // B's own active routine does not deactivate A's (one active routine per user).
    await routines.createRoutine(b, {
      name: "Rutina de B",
      days: [{ dayOfWeek: 1, title: "Día B", exercises: [{ exerciseId: ids.bench!, sets: 3, repMin: 8, repMax: 12 }] }],
    });
    expect((await routines.getActiveRoutine(a))?.name).toBe("Rutina de A");
    expect((await routines.getActiveRoutine(b))?.name).toBe("Rutina de B");

    // Today-only exercises sent by the client are filtered to the ones B can see.
    const plan = await training.getTrainingPlan(b, 1, "2026-11-30", [
      { exerciseId: ids.custom!, sets: 3, repMin: 8, repMax: 12 },
      { exerciseId: ids.bench!, sets: 3, repMin: 8, repMax: 12 },
    ]);
    expect(plan?.items.map((i) => i.exerciseId)).toEqual([ids.bench]);

    await athlete.updateProfile(b, { name: "Atleta B" });
    expect((await athlete.getProfile(a)).name).toBe("Atleta A");
    expect((await athlete.getProfile(b)).name).toBe("Atleta B");
  });

  it("achievement codes are unique per user, not globally", async () => {
    const result = await workouts.logWorkout(b, { strength: [{ exerciseId: ids.bench!, sets: [{ weightKg: 40, reps: 10 }] }] });
    const codes = result.unlocked.map((u) => u.code);
    // The same code A already has (first workout) is unlocked again for B.
    expect(codes).toContain("workouts:1");
    expect((await gamification.listAchievements(a)).every((x) => x.userId === a)).toBe(true);
    // Undo removes only B's log; A's workout stays.
    expect((await workouts.deleteLastWorkout(b))?.workoutId).toBe(result.workoutId);
    expect((await athlete.getAthleteSummary(a)).totalWorkouts).toBe(1);
  });

  it("the achievement log and totals only include the user's own achievements", async () => {
    const own = await gamification.listAchievements(a);
    const log = await gamification.getAchievementLog(a);
    expect(log.total).toBe(own.length);
    expect(log.totalXp).toBe(own.reduce((sum, x) => sum + x.xp, 0));
    expect(log.months.flatMap((m) => m.items.map((i) => i.id)).sort()).toEqual(own.map((x) => x.id).sort());
    expect(await gamification.getAchievementTotals(a)).toEqual({ count: log.total, xp: log.totalXp });
    expect((await gamification.getAchievementLog(b)).total).toBe(0);
    expect(await gamification.getAchievementTotals(b)).toEqual({ count: 0, xp: 0 });
  });

  it("coach tools are bound to the turn's user", async () => {
    const tools = createCoachTools({ userId: b, isAdmin: false, unlocked: [], mutations: [] });
    const run = async (name: string, input: unknown) => {
      const tool = tools.find((t) => t.name === name) as unknown as { run: (i: unknown) => Promise<string> | string };
      return JSON.parse(await tool.run(input)) as Record<string, unknown> & { error?: string };
    };

    const summary = await run("get_athlete_summary", {});
    expect(JSON.stringify(summary)).not.toContain("Notas privadas de A");
    expect(summary.totalWorkouts).toBe(0);
    expect((await run("get_exercise_history", { exerciseId: ids.custom, limit: 10 })).error).toMatch(/No encontré/);
    expect((await run("get_exercise_guide", { exerciseId: ids.custom })).error).toMatch(/No encontré/);
    expect((await run("get_recommendation", { exerciseId: ids.custom })).error).toMatch(/No encontré/);
    expect((await run("update_exercise_guide", { exerciseId: ids.custom, tips: ["x"] })).error).toBeTruthy();
    expect(
      (await run("log_workout", { strength: [{ exerciseId: ids.custom, sets: [{ weightKg: 1, reps: 1 }] }] })).error,
    ).toMatch(/No existe/);
    const found = (await run("find_exercise", { query: "Remo secreto de A" })) as unknown as { id: string }[];
    expect(found.map((e) => e.id)).not.toContain(ids.custom);
    const listed = (await run("list_exercises", {})) as unknown as { id: string }[];
    expect(listed.map((e) => e.id)).not.toContain(ids.custom);
    expect(await run("delete_last_log", {})).toEqual({ deleted: null });
    expect(((await run("get_active_routine", {})) as { name?: string } | null)?.name).toBe("Rutina de B");
    await run("update_athlete_profile", { appendCoachNote: "Nota de B" });

    // Nothing of A changed.
    expect((await athlete.getProfile(a)).coachNotes).toBe("Notas privadas de A");
    expect((await athlete.getProfile(b)).coachNotes).toContain("Nota de B");
    expect((await athlete.getAthleteSummary(a)).totalWorkouts).toBe(1);
  });

  it("the first ADMIN_EMAILS sign-in claims the owner user (and its data) exactly once", async () => {
    vi.stubEnv("ADMIN_EMAILS", "owner@example.com");
    const owner = await users.ensureOwnerUser();
    expect(owner.email).toBeNull();
    // Data of the single-user era lives on the owner user.
    await workouts.logWorkout(owner.id, { strength: [{ exerciseId: ids.bench!, sets: [{ weightKg: 50, reps: 5 }] }] });

    expect(await users.claimOwnerUser({ email: "friend@example.com", name: "Friend" })).toBeNull();
    const claimed = await users.claimOwnerUser({ email: "owner@example.com", name: "Owner", image: "https://example.com/p.png" });
    expect(claimed).toMatchObject({ id: owner.id, email: "owner@example.com", name: "Owner", isOwner: true });
    expect((await athlete.getAthleteSummary(claimed!.id)).totalWorkouts).toBe(1);
    // Already claimed: a second admin gets a regular new user instead.
    vi.stubEnv("ADMIN_EMAILS", "owner@example.com,second@example.com");
    expect(await users.claimOwnerUser({ email: "second@example.com" })).toBeNull();
    expect((await users.ensureOwnerUser()).id).toBe(owner.id);
    expect(users.toAppUser(claimed!).isAdmin).toBe(true);
  });

  it("invitations gate Google sign-in and access; only admins manage them", async () => {
    vi.stubEnv("ADMIN_EMAILS", "owner@example.com");
    vi.stubEnv("NODE_ENV", "production");
    const admin = users.toAppUser((await users.ensureOwnerUser())!);
    const friendRow = (await users.getUserById(b))!;
    const friend = users.toAppUser(friendRow);
    expect(admin.isAdmin).toBe(true);
    expect(friend.isAdmin).toBe(false);

    expect(await users.isEmailAllowed("athlete.b@example.com")).toBe(false);
    expect(await users.hasAccess(friendRow)).toBe(false);
    await expect(users.addInvite(friend, "x@example.com")).rejects.toThrow(/administrador/);
    await expect(users.listInvites(friend)).rejects.toThrow();

    const invite = await users.addInvite(admin, "  Athlete.B@Example.com ");
    expect(invite.email).toBe("athlete.b@example.com");
    await expect(users.addInvite(admin, "athlete.b@example.com")).rejects.toThrow(/ya está invitado/);
    await expect(users.addInvite(admin, "no-es-un-email")).rejects.toThrow(/email válido/);
    expect(await users.isEmailAllowed("ATHLETE.B@example.com")).toBe(true);
    expect(await users.isEmailAllowed("owner@example.com")).toBe(true);
    expect(await users.hasAccess(friendRow)).toBe(true);

    await users.markInviteAccepted("athlete.b@example.com");
    const [listed] = await users.listInvites(admin);
    expect(listed).toMatchObject({ email: "athlete.b@example.com", user: { id: b, coachAccess: "enabled" } });
    expect(listed!.acceptedAt).toBeInstanceOf(Date);

    // The coach is off by default for non-admins; admins grant it per person.
    expect(users.coachEntitled(users.toAppUser((await users.getUserById(b))!))).toBe(false);
    await users.setCoachAccess(admin, b, "granted");
    expect(users.coachEntitled(users.toAppUser((await users.getUserById(b))!))).toBe(true);
    await users.setCoachAccess(admin, b, "disabled");
    const disabled = (await users.getUserById(b))!;
    expect(disabled.coachAccess).toBe("disabled");
    // The legacy column follows the entitlement (rollback safety).
    expect(disabled.coachDisabled).toBe(true);
    expect(users.coachEntitled(users.toAppUser(disabled))).toBe(false);
    await users.setCoachAccess(admin, b, "granted");
    expect(users.coachEntitled(users.toAppUser((await users.getUserById(b))!))).toBe(true);
    await expect(users.setCoachAccess(admin, admin.id, "disabled")).rejects.toThrow();
    await expect(users.setCoachAccess(friend, a, "disabled")).rejects.toThrow();

    // Removing the invitation revokes access on the next request; the data stays.
    await users.removeInvite(admin, invite.id);
    expect(await users.hasAccess((await users.getUserById(b))!)).toBe(false);
    expect((await athlete.getProfile(b)).name).toBe("Atleta B");
  });

  it("coach daily limit for non-admins (admins unlimited) and the disabled switch", async () => {
    vi.stubEnv("COACH_DAILY_LIMIT", "2");
    vi.stubEnv("ADMIN_EMAILS", "owner@example.com");
    const fresh = users.toAppUser((await users.getUserById(await createTestUser("athlete.c@example.com")))!);
    // Off by default for non-admins.
    expect(await usage.checkCoachAccess(fresh)).toMatchObject({ allowed: false, reason: "disabled" });
    const c = { ...fresh, coachAccess: "granted" as const };
    expect(await usage.checkCoachAccess(c)).toEqual({ allowed: true, remaining: 2 });
    await chat.saveChatMessage(c.id, "user", "uno");
    await chat.saveChatMessage(c.id, "assistant", "respuesta");
    expect(await usage.checkCoachAccess(c)).toEqual({ allowed: true, remaining: 1 });
    await chat.saveChatMessage(c.id, "user", "dos");
    const blocked = await usage.checkCoachAccess(c);
    expect(blocked).toMatchObject({ allowed: false, reason: "limit" });
    // Tomorrow the counter starts again.
    expect(await usage.checkCoachAccess(c, new Date(Date.now() + 36 * 3600 * 1000))).toMatchObject({ allowed: true });
    // Other users are unaffected (once A's earlier message has its reply, A has no turn
    // running); admins are unlimited.
    await chat.saveChatMessage(a, "assistant", "Respuesta para A");
    expect(await usage.checkCoachAccess({ ...c, id: a })).toMatchObject({ allowed: true });
    expect(await usage.checkCoachAccess({ ...c, isAdmin: true })).toEqual({ allowed: true, remaining: null });
    expect(await usage.checkCoachAccess({ ...c, coachAccess: "disabled" })).toMatchObject({ allowed: false, reason: "disabled" });
    // "plan" (future paid add-on) grants nothing until billing exists.
    expect(await usage.checkCoachAccess({ ...c, id: a, coachAccess: "plan" })).toMatchObject({ allowed: false, reason: "disabled" });
  });

  it("OAuth tokens for extra scopes are encrypted at rest and per user", async () => {
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", "test-only-token-key");
    const expiresAt = new Date("2027-01-01T00:00:00Z");
    await tokens.saveOAuthTokens(a, "google", { accessToken: "access-a", refreshToken: "refresh-a", expiresAt, scope: "health" });
    const [raw] = await db.execute<{ access_token_enc: string }>(sql`select access_token_enc from oauth_tokens where user_id = ${a}`);
    expect(raw!.access_token_enc).not.toContain("access-a");
    expect(await tokens.getOAuthTokens(a, "google")).toEqual({ accessToken: "access-a", refreshToken: "refresh-a", expiresAt, scope: "health" });
    expect(await tokens.getOAuthTokens(b, "google")).toBeNull();
    // Rotated secret: unreadable → treated as "not connected".
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", "another-key");
    expect(await tokens.getOAuthTokens(a, "google")).toBeNull();
  });
});
