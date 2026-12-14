/**
 * Trainer routines for members: a trainer prepares a routine (from scratch or from a
 * template, tweaked before sending) → the member gets it as a PROPOSED routine plus a
 * notification → the member accepts (it becomes the active routine and starts a new
 * 4-week cycle, like activating a saved routine) or rejects it. Trainers see the status.
 * If the member has not linked the app yet, the routine waits in
 * pending_trainer_routines and is delivered when they link, unless it waited longer than
 * PENDING_ROUTINE_TTL_DAYS or its trainer lost the role (then it is marked expired).
 *
 * "Editar rutina" (adjusting the member's current routine) uses the same flow: the editor opens
 * prefilled with the active routine and sending creates a proposal (adjusts_routine_id set) that
 * the member accepts or rejects as any other. A trainer keeps at most one unanswered proposal
 * per member from it: an open one is edited instead of sending a second one.
 */
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { exercises, pendingTrainerRoutines, routines, trainerProfiles, users, type RoutineDay } from "@/db/schema";
import { DAY_NAMES_ES } from "@/domain/dates";
import { restartedCycleAnchor } from "@/domain/periodization";
import { routineToDraftDays } from "@/domain/trainerRoutineDraft";
import { today } from "../clock";
import { UserFacingError } from "../errors";
import { activation, deactivation, getActiveRoutineRow } from "../routines/repository";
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
  input: { memberUserId: string; trainerUserId: string; name: string; days: RoutineDay[]; templateId: string | null; adjustsRoutineId?: string | null },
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
      adjustsRoutineId: input.adjustsRoutineId ?? null,
    })
    .returning({ id: routines.id });
  if (!row) throw new Error("Routine insert returned no row");
  await createNotification(db, { userId: input.memberUserId, type: "trainer_routine", actorUserId: input.trainerUserId, entityId: row.id });
  return row.id;
}

const NOT_LINKED = "Este socio todavía no ha vinculado la app: aún no tiene una rutina que editar.";
const ROUTINE_CHANGED = "La rutina de este socio cambió mientras la editabas. Vuelve a abrir su ficha.";

/**
 * Sends a routine to a member (proposed, or pending until they link). Audited as create_routine /
 * assign_template, or adjust_routine when it adjusts the member's active routine (`adjustsRoutineId`).
 */
export async function sendRoutineToMember(trainer: TrainerContext, raw: TrainerRoutineInput, meta: AuditMeta, now: Date = new Date()): Promise<SendResult> {
  const input = trainerRoutineSchema.parse(raw);
  const db = getDb();
  const scope = await assertMemberScope(trainer, input.tntMemberId, now, db, meta);
  const templateId = input.templateId ?? null;
  // The template must be one this trainer can see (provenance only; the days come from the editor).
  if (templateId) await templateForAssignment(trainer, templateId);
  const days = [...input.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  if (input.adjustsRoutineId) {
    return sendRoutineAdjustment(trainer, scope, { name: input.name, days, templateId, adjustsRoutineId: input.adjustsRoutineId }, meta);
  }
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

/**
 * "Editar rutina": a proposal that adjusts the member's active routine. The routine must still be
 * the active one; an unanswered proposal of this trainer is updated instead of sending a second
 * one (audited as update_routine), else a new proposal is sent (adjust_routine). The member's own
 * exercises already in the routine may stay.
 */
async function sendRoutineAdjustment(
  trainer: TrainerContext,
  scope: MemberScope,
  input: { name: string; days: RoutineDay[]; templateId: string | null; adjustsRoutineId: string },
  meta: AuditMeta,
): Promise<SendResult> {
  if (!scope.memberUserId) throw new UserFacingError(NOT_LINKED);
  const db = getDb();
  await assertLibraryExercises(db, input.days, scope.memberUserId);
  return db.transaction(async (tx) => {
    await lockTntMember(tx, scope.tntMemberId);
    // The link may have changed since the scope check.
    const memberUserId = await linkedUserOf(tx, scope.tntMemberId);
    if (!memberUserId || memberUserId !== scope.memberUserId) throw new UserFacingError(NOT_LINKED);
    const [current] = await tx
      .select({ id: routines.id })
      .from(routines)
      .where(and(eq(routines.id, input.adjustsRoutineId), eq(routines.userId, memberUserId), eq(routines.active, true)))
      .limit(1);
    if (!current) throw new UserFacingError(ROUTINE_CHANGED);
    const [open] = await tx
      .select({ id: routines.id })
      .from(routines)
      .where(and(eq(routines.userId, memberUserId), eq(routines.assignedByUserId, trainer.userId), eq(routines.source, "trainer"), eq(routines.status, "proposed")))
      .orderBy(desc(routines.createdAt))
      .limit(1)
      .for("update");
    if (open) {
      await tx.update(routines).set({ name: input.name, days: input.days, adjustsRoutineId: current.id }).where(eq(routines.id, open.id));
      await writeTrainerAudit(tx, trainer, { tntMemberId: scope.tntMemberId, memberUserId, action: "update_routine", routineId: open.id }, meta);
      return { delivered: true as const, routineId: open.id };
    }
    const routineId = await insertProposal(tx, {
      memberUserId,
      trainerUserId: trainer.userId,
      name: input.name,
      days: input.days,
      templateId: input.templateId,
      adjustsRoutineId: current.id,
    });
    await writeTrainerAudit(tx, trainer, { tntMemberId: scope.tntMemberId, memberUserId, action: "adjust_routine", routineId }, meta);
    return { delivered: true as const, routineId };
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
  // An adjusted routine may keep the member's own exercises.
  await assertLibraryExercises(db, days, scope.memberUserId);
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

/** One of this trainer's unanswered proposals, open in the editor. */
export interface OpenProposal {
  id: string;
  name: string;
  days: RoutineDay[];
  /** It adjusts the member's routine ("Editar rutina"), rather than being a new one. */
  adjusts: boolean;
}

export interface MemberRoutineEditor {
  scope: MemberScope;
  /** The proposal being edited (one this trainer sent that the member has not answered yet). */
  proposal: OpenProposal | null;
  /** Names of the proposal's exercises (it may keep the member's own ones, outside the library picker). */
  names: Record<string, string>;
}

/** Names of every exercise in `days`, by id. */
async function exerciseNamesFor(db: DbExecutor, days: RoutineDay[]): Promise<Record<string, string>> {
  const ids = [...new Set(days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))];
  if (!ids.length) return {};
  const rows = await db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(inArray(exercises.id, ids));
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}

const openProposalColumns = { id: routines.id, name: routines.name, days: routines.days, adjustsRoutineId: routines.adjustsRoutineId };
const toOpenProposal = ({ adjustsRoutineId, ...row }: { id: string; name: string; days: RoutineDay[]; adjustsRoutineId: string | null }): OpenProposal => ({
  ...row,
  adjusts: adjustsRoutineId !== null,
});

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
      .select(openProposalColumns)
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
    proposal = toOpenProposal(row);
  }
  await writeTrainerAudit(
    db,
    trainer,
    { tntMemberId: scope.tntMemberId, memberUserId: scope.memberUserId, action: "view", routineId: proposal?.id ?? null },
    meta,
  );
  return { scope, proposal, names: proposal ? await exerciseNamesFor(db, proposal.days) : {} };
}

export interface RoutineAdjustEditor {
  scope: MemberScope;
  /** This trainer's unanswered proposal for the member: edited instead of sending a second one. */
  proposal: OpenProposal | null;
  /** Otherwise the member's active routine, as editable days (same name, days, exercises, sets, reps and order). */
  routine: { id: string; name: string; days: RoutineDay[] } | null;
  /** Names of every exercise shown (the member's own ones are outside the library picker). */
  names: Record<string, string>;
}

/**
 * "Editar rutina" on a member's card: opens the editor with this trainer's unanswered proposal
 * when there is one, else prefilled with the member's active routine. Same scope check as every
 * trainer view; audited as a "view" of the routine (or proposal) opened.
 */
export async function openRoutineAdjustEditor(
  trainer: TrainerContext,
  tntMemberId: string,
  meta: AuditMeta,
  now: Date = new Date(),
): Promise<RoutineAdjustEditor> {
  const db = getDb();
  const scope = await assertMemberScope(trainer, tntMemberId, now, db, meta);
  if (!scope.memberUserId) throw new UserFacingError(NOT_LINKED);
  const [open] = await db
    .select(openProposalColumns)
    .from(routines)
    .where(and(eq(routines.userId, scope.memberUserId), eq(routines.assignedByUserId, trainer.userId), eq(routines.source, "trainer"), eq(routines.status, "proposed")))
    .orderBy(desc(routines.createdAt))
    .limit(1);
  const proposal = open ? toOpenProposal(open) : null;
  let routine: RoutineAdjustEditor["routine"] = null;
  if (!proposal) {
    const active = await getActiveRoutineRow(db, scope.memberUserId);
    if (!active) throw new UserFacingError("Este socio no tiene una rutina activa. Prepárale una desde cero o con una plantilla.");
    routine = { id: active.id, name: active.name, days: routineToDraftDays(active.days) };
  }
  const days = proposal?.days ?? routine!.days;
  await writeTrainerAudit(
    db,
    trainer,
    { tntMemberId: scope.tntMemberId, memberUserId: scope.memberUserId, action: "view", routineId: proposal?.id ?? routine!.id },
    meta,
  );
  return { scope, proposal, routine, names: await exerciseNamesFor(db, days) };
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
  /** It adjusts the member's routine ("Tu entrenador X ajustó tu rutina"), rather than being a new one. */
  adjusted: boolean;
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
      adjustsRoutineId: routines.adjustsRoutineId,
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
    adjusted: r.adjustsRoutineId !== null,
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
