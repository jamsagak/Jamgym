/**
 * Trainer routines for members: a trainer prepares a routine (from scratch or from a
 * template, tweaked before sending) → the member gets it as a PROPOSED routine plus a
 * notification → the member accepts (it becomes the active routine and starts a new
 * 4-week cycle, like activating a saved routine) or rejects it. Trainers see the status.
 * If the member has not linked the app yet, the routine waits in
 * pending_trainer_routines and is delivered when they link, unless it waited longer than
 * PENDING_ROUTINE_TTL_DAYS or its trainer lost the role (then it is marked expired).
 */
import { and, asc, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { pendingTrainerRoutines, routines, trainerProfiles, users, type RoutineDay } from "@/db/schema";
import { DAY_NAMES_ES } from "@/domain/dates";
import { restartedCycleAnchor } from "@/domain/periodization";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { activation, deactivation } from "../routines/repository";
import { trainerRoutineSchema, type TrainerRoutineInput } from "../schemas";
import { createNotification, markRoutineProposalNotificationsRead } from "../social/notifications";
import type { TrainerContext } from "./profiles";
import { assertMemberScope, linkedUserOf, writeTrainerAudit, type AuditMeta, type MemberScope } from "./scope";
import { assertLibraryExercises, templateForAssignment } from "./templates";

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

/**
 * Serialises "send a routine to member X" against "link member X" (transaction-scoped
 * advisory lock on the TNT member id). Without it a routine sent while the member is
 * linking could be queued as pending after the link already delivered the queue, and
 * stay undelivered forever. Both sides take it before reading who is linked.
 */
export async function lockTntMember(tx: DbExecutor, tntMemberId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"tnt_member:" + tntMemberId}))`);
}

export type SendResult = { delivered: true; routineId: string } | { delivered: false; pendingId: string };

async function insertProposal(
  db: DbExecutor,
  input: { memberUserId: string; trainerUserId: string; name: string; days: RoutineDay[]; templateId: string | null },
): Promise<string> {
  const [row] = await db
    .insert(routines)
    .values({
      userId: input.memberUserId,
      name: input.name,
      active: false,
      days: input.days,
      source: "trainer",
      status: "proposed",
      assignedByUserId: input.trainerUserId,
      templateId: input.templateId,
    })
    .returning({ id: routines.id });
  if (!row) throw new Error("Routine insert returned no row");
  await createNotification(db, { userId: input.memberUserId, type: "trainer_routine", actorUserId: input.trainerUserId, entityId: row.id });
  return row.id;
}

/** Sends a routine to a member (proposed, or pending until they link). Audited as create_routine / assign_template. */
export async function sendRoutineToMember(trainer: TrainerContext, raw: TrainerRoutineInput, meta: AuditMeta, now: Date = new Date()): Promise<SendResult> {
  const input = trainerRoutineSchema.parse(raw);
  const db = getDb();
  const scope = await assertMemberScope(trainer, input.tntMemberId, now, db, meta);
  const templateId = input.templateId ?? null;
  // The template must be one this trainer can see (provenance only; the days come from the editor).
  if (templateId) await templateForAssignment(trainer, templateId);
  const days = [...input.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  await assertLibraryExercises(db, days);
  const action = templateId ? "assign_template" : "create_routine";

  return db.transaction(async (tx) => {
    // Re-read the link under the member lock: the member may have linked since the scope check.
    await lockTntMember(tx, scope.tntMemberId);
    const memberUserId = await linkedUserOf(tx, scope.tntMemberId);
    if (memberUserId) {
      const routineId = await insertProposal(tx, { memberUserId, trainerUserId: trainer.userId, name: input.name, days, templateId });
      await writeTrainerAudit(tx, trainer, { tntMemberId: scope.tntMemberId, memberUserId, action, routineId }, meta);
      return { delivered: true as const, routineId };
    }
    const [pending] = await tx
      .insert(pendingTrainerRoutines)
      .values({ tntMemberId: scope.tntMemberId, trainerUserId: trainer.userId, name: input.name, days, templateId })
      .returning({ id: pendingTrainerRoutines.id });
    if (!pending) throw new Error("Pending routine insert returned no row");
    // routine_id holds the pending routine's id until it is delivered.
    await writeTrainerAudit(tx, trainer, { tntMemberId: scope.tntMemberId, memberUserId: null, action, routineId: pending.id }, meta);
    return { delivered: false as const, pendingId: pending.id };
  });
}

/** Edits a routine this trainer proposed while the member has not answered yet. Audited as update_routine. */
export async function updateProposedRoutine(
  trainer: TrainerContext,
  routineId: string,
  raw: TrainerRoutineInput,
  meta: AuditMeta,
  now: Date = new Date(),
): Promise<void> {
  const input = trainerRoutineSchema.parse(raw);
  if (!isUuid(String(routineId))) throw new UserFacingError("Rutina no encontrada.");
  const db = getDb();
  const scope = await assertMemberScope(trainer, input.tntMemberId, now, db, meta);
  if (!scope.memberUserId) throw new UserFacingError("Rutina no encontrada.");
  const days = [...input.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  await assertLibraryExercises(db, days);
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(routines)
      .set({ name: input.name, days })
      .where(
        and(
          eq(routines.id, routineId),
          eq(routines.userId, scope.memberUserId!),
          eq(routines.assignedByUserId, trainer.userId),
          eq(routines.source, "trainer"),
          eq(routines.status, "proposed"),
        ),
      )
      .returning({ id: routines.id });
    if (!updated.length) throw new UserFacingError("Solo puedes cambiar rutinas tuyas que el socio aún no ha respondido.");
    await writeTrainerAudit(tx, trainer, { tntMemberId: scope.tntMemberId, memberUserId: scope.memberUserId, action: "update_routine", routineId }, meta);
  });
}

export interface MemberRoutineEditor {
  scope: MemberScope;
  /** The proposal being edited (one this trainer sent that the member has not answered yet). */
  proposal: { id: string; name: string; days: RoutineDay[] } | null;
}

/**
 * Opens the routine editor for a member (the trainer must still be in scope), with one
 * of this trainer's unanswered proposals when `proposalId` is given. Audited as a
 * "view" (with the routine id when a proposal is opened).
 */
export async function openMemberRoutineEditor(
  trainer: TrainerContext,
  tntMemberId: string,
  proposalId: string | null,
  meta: AuditMeta,
  now: Date = new Date(),
): Promise<MemberRoutineEditor> {
  if (proposalId !== null && !isUuid(String(proposalId))) throw new UserFacingError("Rutina no encontrada.");
  const db = getDb();
  const scope = await assertMemberScope(trainer, tntMemberId, now, db, meta);
  let proposal: MemberRoutineEditor["proposal"] = null;
  if (proposalId !== null) {
    if (!scope.memberUserId) throw new UserFacingError("Rutina no encontrada.");
    const [row] = await db
      .select({ id: routines.id, name: routines.name, days: routines.days })
      .from(routines)
      .where(
        and(
          eq(routines.id, proposalId),
          eq(routines.userId, scope.memberUserId),
          eq(routines.assignedByUserId, trainer.userId),
          eq(routines.status, "proposed"),
        ),
      )
      .limit(1);
    if (!row) throw new UserFacingError("Solo puedes cambiar rutinas tuyas que el socio aún no ha respondido.");
    proposal = row;
  }
  await writeTrainerAudit(
    db,
    trainer,
    { tntMemberId: scope.tntMemberId, memberUserId: scope.memberUserId, action: "view", routineId: proposal?.id ?? null },
    meta,
  );
  return { scope, proposal };
}

/** A routine queued for an unlinked member is delivered only within this many days. */
export const PENDING_ROUTINE_TTL_DAYS = 30;

/**
 * Marks `tntMemberId`'s queued routines as expired (kept, never delivered) when they waited
 * longer than PENDING_ROUTINE_TTL_DAYS or their trainer no longer holds the role.
 */
export async function expirePendingRoutines(db: DbExecutor, tntMemberId: string, now: Date = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - PENDING_ROUTINE_TTL_DAYS * 86_400_000);
  const trainerGone = sql`not exists (select 1 from ${trainerProfiles} where ${trainerProfiles.userId} = ${pendingTrainerRoutines.trainerUserId} and ${trainerProfiles.revokedAt} is null)`;
  await db
    .update(pendingTrainerRoutines)
    .set({ expiredAt: now })
    .where(
      and(
        eq(pendingTrainerRoutines.tntMemberId, tntMemberId),
        isNull(pendingTrainerRoutines.deliveredAt),
        isNull(pendingTrainerRoutines.expiredAt),
        or(lt(pendingTrainerRoutines.createdAt, cutoff), trainerGone),
      ),
    );
}

/** Turns the routines waiting for `tntMemberId` into proposals for the user who just linked (expired ones stay). */
export async function deliverPendingRoutines(db: DbExecutor, memberUserId: string, tntMemberId: string, now: Date = new Date()): Promise<number> {
  await expirePendingRoutines(db, tntMemberId, now);
  const pending = await db
    .select()
    .from(pendingTrainerRoutines)
    .where(
      and(
        eq(pendingTrainerRoutines.tntMemberId, tntMemberId),
        isNull(pendingTrainerRoutines.deliveredAt),
        isNull(pendingTrainerRoutines.expiredAt),
      ),
    )
    .orderBy(asc(pendingTrainerRoutines.createdAt));
  for (const p of pending) {
    const routineId = await insertProposal(db, {
      memberUserId,
      trainerUserId: p.trainerUserId,
      name: p.name,
      days: p.days,
      templateId: p.templateId,
    });
    await db
      .update(pendingTrainerRoutines)
      .set({ deliveredAt: now, deliveredRoutineId: routineId })
      .where(eq(pendingTrainerRoutines.id, p.id));
  }
  return pending.length;
}

// ---------------------------------------------------------------------------
// Member side
// ---------------------------------------------------------------------------

export interface RoutineProposal {
  id: string;
  name: string;
  /** The trainer's display name (null when the account or its name is gone). */
  trainerName: string | null;
  createdAt: Date;
  days: { dayOfWeek: number; dayName: string; title: string; exercises: number }[];
}

/** Trainer routines waiting for the member's answer (newest first). */
export async function listRoutineProposals(userId: string): Promise<RoutineProposal[]> {
  const rows = await getDb()
    .select({
      id: routines.id,
      name: routines.name,
      days: routines.days,
      createdAt: routines.createdAt,
      trainerName: sql<string | null>`coalesce(${trainerProfiles.displayName}, ${users.name})`,
    })
    .from(routines)
    .leftJoin(users, eq(users.id, routines.assignedByUserId))
    .leftJoin(trainerProfiles, eq(trainerProfiles.userId, routines.assignedByUserId))
    .where(and(eq(routines.userId, userId), eq(routines.status, "proposed")))
    .orderBy(desc(routines.createdAt));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    trainerName: r.trainerName,
    createdAt: r.createdAt,
    days: [...r.days]
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
      .map((d) => ({ dayOfWeek: d.dayOfWeek, dayName: DAY_NAMES_ES[d.dayOfWeek] ?? "", title: d.title, exercises: d.exercises.length })),
  }));
}

/** Accepts a proposal: it becomes the active routine and a new 4-week cycle starts this week. */
export async function acceptRoutineProposal(userId: string, routineId: string, date: string = today()): Promise<void> {
  if (!isUuid(String(routineId))) throw new UserFacingError("Rutina no encontrada.");
  await getDb().transaction(async (tx) => {
    const [target] = await tx
      .select({ id: routines.id })
      .from(routines)
      .where(and(eq(routines.id, routineId), eq(routines.userId, userId), eq(routines.status, "proposed")))
      .limit(1);
    if (!target) throw new UserFacingError("Rutina no encontrada.");
    await tx
      .update(routines)
      .set(deactivation())
      .where(and(eq(routines.userId, userId), eq(routines.active, true)));
    await tx
      .update(routines)
      .set({ ...activation(), status: "accepted", respondedAt: new Date(), cycleStartDate: restartedCycleAnchor(date) })
      .where(and(eq(routines.id, routineId), eq(routines.userId, userId)));
    await markRoutineProposalNotificationsRead(tx, userId, routineId);
  });
}

export async function rejectRoutineProposal(userId: string, routineId: string): Promise<void> {
  if (!isUuid(String(routineId))) throw new UserFacingError("Rutina no encontrada.");
  await getDb().transaction(async (tx) => {
    const updated = await tx
      .update(routines)
      .set({ status: "rejected", respondedAt: new Date() })
      .where(and(eq(routines.id, routineId), eq(routines.userId, userId), eq(routines.status, "proposed")))
      .returning({ id: routines.id });
    if (!updated.length) throw new UserFacingError("Rutina no encontrada.");
    await markRoutineProposalNotificationsRead(tx, userId, routineId);
  });
}
