/**
 * "Editar rutina" (a trainer adjusts a member's current routine) against a real Postgres (runs
 * only with TEST_DATABASE_URL; the database is wiped). TNT is never called: a stub gateway
 * answers the staff and trainer/member-lookup calls and counts them.
 *
 * Covers: no access without a lookup or once TNT says out of scope (scope_denied row, nothing
 * created); the editor prefilled with exactly the active routine (name, days, exercises, sets,
 * rep ranges, order, the member's own exercises); sending creates a proposal through the
 * existing flow ("ajustó tu rutina" on Hoy and in notifications) and the active routine only
 * changes when the member accepts, with the streak intact; an unanswered proposal of the
 * trainer is edited, never duplicated; the active routine changing under the editor; audit rows;
 * and the top bar's trainer check never calling TNT.
 */
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays } from "@/domain/dates";
import type { AppUser } from "@/server/users/service";
import { createTestUser, onDate, truncateTables } from "./helpers";

const session = vi.hoisted(() => ({ user: null as AppUser | null }));
vi.mock("@/server/users/currentUser", () => ({
  requireUser: async () => {
    if (!session.user) throw new Error("no session");
    return session.user;
  },
  requireSignedInUser: async () => {
    if (!session.user) throw new Error("no session");
    return { status: "ok", user: session.user };
  },
  getCurrentUser: async () => session.user,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7", "user-agent": "vitest-agent" }),
  cookies: async () => ({ get: () => undefined, set: () => {} }),
}));

const TEST_URL = process.env.TEST_DATABASE_URL;

/** The stub TNT: two trainers, Ana (linked) and Beto (not linked); scope is "<staffId>:<code>". */
const tnt = {
  calls: 0,
  scope: new Set<string>(),
  reset() {
    this.calls = 0;
    this.scope = new Set(["s-1:TNT0001", "s-1:TNT0002"]);
  },
};
const STAFF = {
  "trainer1@example.com": { id: "s-1", role: "trainer", active: true, gymIds: ["g1"], external: false, displayName: "Tomás Entrenador" },
  "trainer2@example.com": { id: "s-2", role: "trainer", active: true, gymIds: ["g1"], external: false, displayName: "Tere Entrenadora" },
} as const;
const MEMBERS: Record<string, { id: string; displayName: string }> = {
  TNT0001: { id: "m-ana", displayName: "Ana T." },
  TNT0002: { id: "m-beto", displayName: "Beto T." },
};

describe.skipIf(!TEST_URL)("trainer edits a member's routine (real database, stub TNT)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let schema: typeof import("@/db/schema");
  let users: typeof import("@/server/users/service");
  let profiles: typeof import("@/server/trainer/profiles");
  let scope: typeof import("@/server/trainer/scope");
  let assignments: typeof import("@/server/trainer/assignments");
  let members: typeof import("@/server/trainer/members");
  let routines: typeof import("@/server/routines/service");
  let notifications: typeof import("@/server/social/notifications");
  let trainerActions: typeof import("@/app/entrenador/actions");
  let rutinaActions: typeof import("@/app/rutina/actions");
  let getTrainingStreak: typeof import("@/server/gamification/service").getTrainingStreak;
  let logWorkout: typeof import("@/server/workouts/service").logWorkout;
  let routineToDraftDays: typeof import("@/domain/trainerRoutineDraft").routineToDraftDays;
  let date = "";
  let lib: string[] = [];

  const asUser = async (id: string) => users.toAppUser((await users.getUserById(id))!);
  const signInAs = async (id: string) => {
    session.user = await asUser(id);
    return session.user;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    await (await import("@/db/seed")).seed();
    schema = await import("@/db/schema");
    users = await import("@/server/users/service");
    profiles = await import("@/server/trainer/profiles");
    scope = await import("@/server/trainer/scope");
    assignments = await import("@/server/trainer/assignments");
    members = await import("@/server/trainer/members");
    routines = await import("@/server/routines/service");
    notifications = await import("@/server/social/notifications");
    trainerActions = await import("@/app/entrenador/actions");
    rutinaActions = await import("@/app/rutina/actions");
    getTrainingStreak = (await import("@/server/gamification/service")).getTrainingStreak;
    logWorkout = (await import("@/server/workouts/service")).logWorkout;
    routineToDraftDays = (await import("@/domain/trainerRoutineDraft")).routineToDraftDays;
    date = (await import("@/server/clock")).today();
    const { TntError } = await import("@/server/tnt/port");
    const gateway = {
      kind: "test",
      resolveStaffByEmail: async (email: string) => {
        tnt.calls++;
        const staff = STAFF[email as keyof typeof STAFF];
        if (!staff) throw new TntError("not_found", "staff/resolve-email");
        return { ...staff, gymIds: [...staff.gymIds] };
      },
      trainerMemberLookup: async ({ staffId, code }: { staffId: string; code: string }) => {
        tnt.calls++;
        const member = MEMBERS[code];
        if (!member || !tnt.scope.has(`${staffId}:${code}`)) throw new TntError("not_found", "trainer/member-lookup");
        return { ...member, code, homeGymName: "Sede Uno", membershipActive: true, accessGymNames: ["Sede Uno"] };
      },
    } as unknown as import("@/server/tnt/port").TntGateway;
    (await import("@/server/tnt/gateway")).setTntGatewayForTests(gateway);
    const rows = await db.execute<{ id: string }>(sql`select id from exercises where owner_user_id is null and archived = false and type = 'strength' order by name limit 5`);
    lib = rows.map((r) => r.id);
  });

  afterAll(async () => {
    (await import("@/server/tnt/gateway")).setTntGatewayForTests(null);
    await closeDb?.();
  });

  beforeEach(async () => {
    tnt.reset();
    session.user = null;
    await truncateTables("trainer_audit_log, pending_trainer_routines");
    await db.execute(sql.raw("delete from users"));
  });

  /**
   * Trainers t1 and t2, Ana linked with an every-day routine trained on each of the last 9 days
   * (streak 9) that includes one exercise of her own, and Beto (not linked). t1 looked both up.
   */
  async function world() {
    const ids = {
      t1: await createTestUser("trainer1@example.com"),
      t2: await createTestUser("trainer2@example.com"),
      ana: await createTestUser("ana@example.com"),
    };
    await profiles.syncTrainerFromStaff(ids.t1, { ...STAFF["trainer1@example.com"], gymIds: ["g1"] });
    await profiles.syncTrainerFromStaff(ids.t2, { ...STAFF["trainer2@example.com"], gymIds: ["g1"] });
    await db.insert(schema.tntMemberLinks).values({ userId: ids.ana, tntMemberId: "m-ana", memberCode: "TNT0001", method: "email" });
    const { createExercise } = await import("@/server/exercises/service");
    const own = (await createExercise(ids.ana, { name: "Remo con banda en casa", type: "strength", muscleGroup: "back" })).exercise.id;
    // Every day: lib[0] first, then a day-specific order, so the prefill must keep each order.
    const days = [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
      dayOfWeek,
      title: dayOfWeek % 2 ? "Empuje" : "Tirón",
      exercises:
        dayOfWeek % 2
          ? [
              { exerciseId: lib[0]!, sets: 4, repMin: 6, repMax: 8 },
              { exerciseId: lib[1]!, sets: 3, repMin: 10, repMax: 12 },
            ]
          : [
              { exerciseId: lib[0]!, sets: 5, repMin: 3, repMax: 5 },
              { exerciseId: own, sets: 2, repMin: 12, repMax: 15 },
              { exerciseId: lib[2]!, sets: 3, repMin: 8, repMax: 10 },
            ],
    }));
    const active = await routines.createRoutine(ids.ana, { name: "Rutina de Ana", days });
    await db.execute(sql`update routines set created_at = now() - interval '10 days' where id = ${active.id}`);
    for (let i = 9; i >= 1; i--) {
      const day = addDays(date, -i);
      await onDate(day, () => logWorkout(ids.ana, { performedOn: day, strength: [{ exerciseId: lib[0]!, sets: [{ weightKg: 40, reps: 8 }] }] }));
    }
    const t1 = (await profiles.getTrainerContext(await asUser(ids.t1)))!;
    const t2 = (await profiles.getTrainerContext(await asUser(ids.t2)))!;
    await scope.lookupMemberByCode(t1, "TNT0001", scope.NO_META);
    await scope.lookupMemberByCode(t1, "TNT0002", scope.NO_META);
    return { ...ids, t1Ctx: t1, t2Ctx: t2, own, activeId: active.id };
  }

  const oneDay = () => [{ dayOfWeek: 1, title: "Día 1", exercises: [{ exerciseId: lib[0]!, sets: 3, repMin: 8, repMax: 12 }] }];

  const auditRows = () =>
    db
      .select({ trainerUserId: schema.trainerAuditLog.trainerUserId, action: schema.trainerAuditLog.action, routineId: schema.trainerAuditLog.routineId, tntMemberId: schema.trainerAuditLog.tntMemberId })
      .from(schema.trainerAuditLog)
      .orderBy(schema.trainerAuditLog.at);
  const proposalsOf = (userId: string) =>
    db.select().from(schema.routines).where(and(eq(schema.routines.userId, userId), eq(schema.routines.status, "proposed")));

  it("no access without a lookup or once TNT says out of scope: denied, audited, nothing created", async () => {
    const w = await world();
    expect(await getTrainingStreak(w.ana, date)).toBe(9);

    // t2 never looked Ana up.
    await expect(assignments.openRoutineAdjustEditor(w.t2Ctx, "m-ana", scope.NO_META)).rejects.toThrow(/Busca al socio/);
    await signInAs(w.t2);
    expect(await trainerActions.sendRoutineAction({ tntMemberId: "m-ana", name: "Intruso", days: oneDay(), adjustsRoutineId: w.activeId })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Busca al socio/),
    });

    // A non-trainer gets nothing either.
    await signInAs(w.ana);
    expect(await trainerActions.sendRoutineAction({ tntMemberId: "m-ana", name: "Yo misma", days: oneDay(), adjustsRoutineId: w.activeId })).toMatchObject({
      ok: false,
      error: "Esta sección es solo para entrenadores de TNT.",
    });

    // TNT now says Ana is outside t1's scope: denied, relationship forgotten, scope_denied row.
    tnt.scope.delete("s-1:TNT0001");
    await expect(assignments.openRoutineAdjustEditor(w.t1Ctx, "m-ana", scope.NO_META)).rejects.toThrow(scope.OUT_OF_SCOPE_MESSAGE);
    await expect(
      assignments.sendRoutineToMember(w.t1Ctx, { tntMemberId: "m-ana", name: "Fuera", days: routineToDraftDays((await routines.getActiveRoutine(w.ana))!.days), adjustsRoutineId: w.activeId }, scope.NO_META),
    ).rejects.toThrow(/Busca al socio/);
    expect(await proposalsOf(w.ana)).toEqual([]);
    expect((await auditRows()).map((r) => r.action)).toEqual(["lookup", "lookup", "scope_denied"]);
    expect((await routines.getActiveRoutine(w.ana))!.id).toBe(w.activeId);
  });

  it("the editor opens prefilled with exactly the active routine (and a view audit row)", async () => {
    const w = await world();
    const [stored] = await db.select().from(schema.routines).where(eq(schema.routines.id, w.activeId));
    const opened = await assignments.openRoutineAdjustEditor(w.t1Ctx, "m-ana", { ip: "203.0.113.9", userAgent: "vitest-agent" });
    expect(opened.proposal).toBeNull();
    expect(opened.routine).toEqual({ id: w.activeId, name: "Rutina de Ana", days: stored!.days });
    // Same days, exercises, sets, rep ranges and order as the member's routine.
    expect(opened.routine!.days.map((d) => d.exercises.map((e) => e.exerciseId))[1]).toEqual([lib[0], w.own, lib[2]]);
    expect(opened.routine!.days).toEqual(routineToDraftDays((await routines.getActiveRoutine(w.ana))!.days));
    // Names for every exercise, including Ana's own (outside the trainer's library picker).
    expect(opened.names[w.own]).toBe("Remo con banda en casa");
    expect(Object.keys(opened.names).sort()).toEqual([lib[0], lib[1], lib[2], w.own].sort());
    const [view] = await db.select().from(schema.trainerAuditLog).where(sql`action = 'view' and routine_id = ${w.activeId}`);
    expect(view).toMatchObject({ trainerUserId: w.t1, tntMemberId: "m-ana", memberUserId: w.ana, ip: "203.0.113.9" });

    // Nothing to edit for a member without the app, or without an active routine.
    await expect(assignments.openRoutineAdjustEditor(w.t1Ctx, "m-beto", scope.NO_META)).rejects.toThrow(/todavía no ha vinculado la app/);
    await db.update(schema.routines).set({ active: false }).where(eq(schema.routines.id, w.activeId));
    await expect(assignments.openRoutineAdjustEditor(w.t1Ctx, "m-ana", scope.NO_META)).rejects.toThrow(/no tiene una rutina activa/);
  });

  it("sending creates a proposal; the routine changes only when the member accepts, and the streak stays", async () => {
    const w = await world();
    const opened = await assignments.openRoutineAdjustEditor(w.t1Ctx, "m-ana", scope.NO_META);
    // The trainer adds an exercise to Tuesday, removes Ana's own one there, changes Monday's sets,
    // reorders Wednesday and drops Sunday.
    const edited = opened
      .routine!.days.filter((d) => d.dayOfWeek !== 7)
      .map((d) => {
        if (d.dayOfWeek === 1) return { ...d, exercises: d.exercises.map((e, i) => (i === 0 ? { ...e, sets: 5, repMin: 5, repMax: 7 } : e)) };
        if (d.dayOfWeek === 2) return { ...d, exercises: [...d.exercises.filter((e) => e.exerciseId !== w.own), { exerciseId: lib[3]!, sets: 3, repMin: 12, repMax: 15 }] };
        if (d.dayOfWeek === 3) return { ...d, exercises: [...d.exercises].reverse() };
        return d;
      });

    await signInAs(w.t1);
    const sent = await trainerActions.sendRoutineAction({ tntMemberId: "m-ana", name: "Rutina de Ana (ajustada)", days: edited, adjustsRoutineId: w.activeId });
    expect(sent).toMatchObject({ ok: true, data: { delivered: true } });
    const proposalId = sent.ok && sent.data.delivered ? sent.data.routineId : "";
    const [proposal] = await proposalsOf(w.ana);
    expect(proposal).toMatchObject({ id: proposalId, status: "proposed", active: false, source: "trainer", assignedByUserId: w.t1, adjustsRoutineId: w.activeId });
    expect(proposal!.days).toEqual(edited);

    // Consent unchanged: nothing changes for Ana until she answers.
    expect((await routines.getActiveRoutine(w.ana))!.id).toBe(w.activeId);
    expect(await assignments.listRoutineProposals(w.ana)).toEqual([
      expect.objectContaining({ id: proposalId, adjusted: true, trainerName: "Tomás Entrenador", name: "Rutina de Ana (ajustada)" }),
    ]);
    const [note] = (await notifications.listNotifications(w.ana)).filter((n) => n.type === "trainer_routine");
    expect(note).toMatchObject({ text: "Tu entrenador Tomás Entrenador ajustó tu rutina.", href: "/rutina#propuestas" });

    // The card's "Rutinas enviadas" shows it pending.
    const view = await members.getTrainerMemberView(w.t1Ctx, "m-ana", scope.NO_META);
    expect(view.sent).toEqual([expect.objectContaining({ id: proposalId, status: "proposed" })]);
    expect(view.training!.routineMedia[lib[0]!]).toMatchObject({ cardio: false });

    // Ana accepts through the existing path.
    await signInAs(w.ana);
    expect(await rutinaActions.acceptRoutineProposalAction(proposalId)).toEqual({ ok: true, data: undefined });
    const active = (await routines.getActiveRoutine(w.ana))!;
    expect(active).toMatchObject({ id: proposalId, name: "Rutina de Ana (ajustada)" });
    expect(routineToDraftDays(active.days)).toEqual(edited);
    // The previous routine is kept (saved routines) with its active period, so the streak still follows it.
    const [previous] = await db.select().from(schema.routines).where(eq(schema.routines.id, w.activeId));
    expect(previous).toMatchObject({ active: false, status: "accepted", archivedAt: null });
    expect(previous!.deactivatedAt).not.toBeNull();
    expect((await routines.listSavedRoutines(w.ana)).map((r) => r.id)).toEqual([w.activeId]);
    expect(await getTrainingStreak(w.ana, date)).toBe(9);

    expect((await auditRows()).filter((r) => r.trainerUserId === w.t1).map((r) => [r.action, r.routineId])).toEqual([
      ["lookup", null],
      ["lookup", null],
      ["view", w.activeId],
      ["adjust_routine", proposalId],
      ["view", null],
    ]);
  });

  it("an unanswered proposal of the trainer is edited, never duplicated", async () => {
    const w = await world();
    const base = (await assignments.openRoutineAdjustEditor(w.t1Ctx, "m-ana", scope.NO_META)).routine!;
    const first = await assignments.sendRoutineToMember(w.t1Ctx, { tntMemberId: "m-ana", name: "Ajuste 1", days: base.days.slice(0, 3), adjustsRoutineId: w.activeId }, scope.NO_META);
    const proposalId = first.delivered ? first.routineId : "";

    // "Editar rutina" again: the open proposal comes back, not the active routine.
    const reopened = await assignments.openRoutineAdjustEditor(w.t1Ctx, "m-ana", scope.NO_META);
    expect(reopened.routine).toBeNull();
    expect(reopened.proposal).toEqual({ id: proposalId, name: "Ajuste 1", days: base.days.slice(0, 3), adjusts: true });
    expect(reopened.names[w.own]).toBe("Remo con banda en casa");
    // The proposal editor (?propuesta=) sees the same proposal.
    expect((await assignments.openMemberRoutineEditor(w.t1Ctx, "m-ana", proposalId, scope.NO_META)).proposal).toMatchObject({ id: proposalId, adjusts: true });

    // Sending another adjustment (e.g. from a second tab) updates the same proposal.
    await signInAs(w.t1);
    const again = await trainerActions.sendRoutineAction({ tntMemberId: "m-ana", name: "Ajuste 2", days: base.days.slice(0, 2), adjustsRoutineId: w.activeId });
    expect(again).toEqual({ ok: true, data: { delivered: true, routineId: proposalId } });
    // Editing it through the proposal editor keeps Ana's own exercise allowed.
    expect(await trainerActions.updateProposalAction(proposalId, { tntMemberId: "m-ana", name: "Ajuste 3", days: base.days.slice(1, 2) })).toEqual({ ok: true, data: undefined });
    const open = await proposalsOf(w.ana);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ id: proposalId, name: "Ajuste 3", adjustsRoutineId: w.activeId, days: base.days.slice(1, 2) });
    // One notification for the one proposal.
    expect((await notifications.listNotifications(w.ana)).filter((n) => n.type === "trainer_routine")).toHaveLength(1);

    // Once Ana answers it, a from-scratch proposal of t1 is reused the same way (it becomes the adjustment).
    await signInAs(w.ana);
    expect(await rutinaActions.rejectRoutineProposalAction(proposalId)).toEqual({ ok: true, data: undefined });
    const scratch = await assignments.sendRoutineToMember(w.t1Ctx, { tntMemberId: "m-ana", name: "Desde cero", days: [{ dayOfWeek: 1, title: "Día 1", exercises: [{ exerciseId: lib[0]!, sets: 3, repMin: 8, repMax: 12 }] }] }, scope.NO_META);
    const scratchId = scratch.delivered ? scratch.routineId : "";
    const reused = await assignments.sendRoutineToMember(w.t1Ctx, { tntMemberId: "m-ana", name: "Ajuste 4", days: base.days, adjustsRoutineId: w.activeId }, scope.NO_META);
    expect(reused).toEqual({ delivered: true, routineId: scratchId });
    expect((await proposalsOf(w.ana)).map((r) => [r.id, r.name, r.adjustsRoutineId])).toEqual([[scratchId, "Ajuste 4", w.activeId]]);

    // Another trainer's proposals are never touched: t2 (once in scope) gets their own.
    tnt.scope.add("s-2:TNT0001");
    await scope.lookupMemberByCode(w.t2Ctx, "TNT0001", scope.NO_META);
    const t2Sent = await assignments.sendRoutineToMember(w.t2Ctx, { tntMemberId: "m-ana", name: "De Tere", days: base.days, adjustsRoutineId: w.activeId }, scope.NO_META);
    expect(t2Sent.delivered && t2Sent.routineId).not.toBe(scratchId);
    expect(await proposalsOf(w.ana)).toHaveLength(2);

    expect((await auditRows()).filter((r) => r.trainerUserId === w.t1 && r.action !== "lookup").map((r) => [r.action, r.routineId])).toEqual([
      ["view", w.activeId],
      ["adjust_routine", proposalId],
      ["view", proposalId],
      ["view", proposalId],
      ["update_routine", proposalId],
      ["update_routine", proposalId],
      ["create_routine", scratchId],
      ["update_routine", scratchId],
    ]);
  });

  it("the active routine changing under the editor is refused; other people's exercises never pass", async () => {
    const w = await world();
    const base = (await assignments.openRoutineAdjustEditor(w.t1Ctx, "m-ana", scope.NO_META)).routine!;
    // Ana switches to another routine meanwhile.
    await routines.createRoutine(w.ana, { name: "Otra", days: [{ dayOfWeek: 1, title: "Día", exercises: [{ exerciseId: lib[0]!, sets: 3, repMin: 8, repMax: 12 }] }] });
    await expect(
      assignments.sendRoutineToMember(w.t1Ctx, { tntMemberId: "m-ana", name: "Tarde", days: base.days, adjustsRoutineId: w.activeId }, scope.NO_META),
    ).rejects.toThrow(/cambió mientras la editabas/);
    // An id that is not Ana's routine at all.
    const other = await createTestUser("otra@example.com");
    const foreign = await routines.createRoutine(other, { name: "Ajena", days: [{ dayOfWeek: 1, title: "Día", exercises: [{ exerciseId: lib[0]!, sets: 3, repMin: 8, repMax: 12 }] }] });
    await expect(
      assignments.sendRoutineToMember(w.t1Ctx, { tntMemberId: "m-ana", name: "Ajena", days: base.days, adjustsRoutineId: foreign.id }, scope.NO_META),
    ).rejects.toThrow(/cambió mientras la editabas/);
    // Someone else's own exercise is refused, and a plain routine still allows only library exercises.
    const { createExercise } = await import("@/server/exercises/service");
    const theirs = (await createExercise(other, { name: "Ejercicio ajeno", type: "strength", muscleGroup: "legs" })).exercise.id;
    const active = (await routines.getActiveRoutine(w.ana))!;
    const withTheirs = [{ dayOfWeek: 1, title: "Día", exercises: [{ exerciseId: theirs, sets: 3, repMin: 8, repMax: 12 }] }];
    await expect(
      assignments.sendRoutineToMember(w.t1Ctx, { tntMemberId: "m-ana", name: "Ajena", days: withTheirs, adjustsRoutineId: active.id }, scope.NO_META),
    ).rejects.toThrow(/Usa ejercicios de la biblioteca/);
    const withOwn = [{ dayOfWeek: 1, title: "Día", exercises: [{ exerciseId: w.own, sets: 3, repMin: 8, repMax: 12 }] }];
    await expect(assignments.sendRoutineToMember(w.t1Ctx, { tntMemberId: "m-ana", name: "Nueva", days: withOwn }, scope.NO_META)).rejects.toThrow(
      /Usa ejercicios de la biblioteca/,
    );
    // Not linked: nothing to adjust.
    await expect(
      assignments.sendRoutineToMember(w.t1Ctx, { tntMemberId: "m-beto", name: "Beto", days: base.days.slice(0, 1), adjustsRoutineId: w.activeId }, scope.NO_META),
    ).rejects.toThrow(/todavía no ha vinculado la app/);
    expect(await proposalsOf(w.ana)).toEqual([]);
  });

  it("the top bar's trainer check reads only the local role row, never TNT", async () => {
    const w = await world();
    tnt.calls = 0;
    expect(await profiles.hasTrainerRole(db, w.t1)).toBe(true);
    expect(await profiles.hasTrainerRole(db, w.ana)).toBe(false);
    // Due for re-verification (verified 30 h ago): still shown, and TNT is not asked.
    await db.update(schema.trainerProfiles).set({ verifiedAt: new Date(Date.now() - 30 * 3_600_000) }).where(eq(schema.trainerProfiles.userId, w.t1));
    expect(await profiles.hasTrainerRole(db, w.t1)).toBe(true);
    // Revoked: hidden.
    await db.update(schema.trainerProfiles).set({ revokedAt: new Date() }).where(eq(schema.trainerProfiles.userId, w.t2));
    expect(await profiles.hasTrainerRole(db, w.t2)).toBe(false);
    expect(tnt.calls).toBe(0);
  });
});
