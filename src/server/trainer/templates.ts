/**
 * Routine templates of trainers ("Plantillas"): personal, or shared with the trainer's
 * sedes. Only the owner edits or deletes; trainers who can see a shared template can
 * duplicate it or assign it. Exercises must come from the shared library (a trainer's
 * own custom exercises would not exist for the member). Never stores weights.
 */
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { exercises, trainerTemplates, users, type RoutineDay, type TrainerTemplateRow } from "@/db/schema";
import { DAY_NAMES_ES } from "@/domain/dates";
import { templateVisibleTo } from "@/domain/trainerAccess";
import type { Experience, Goal } from "@/domain/types";
import { UserFacingError } from "../errors";
import { trainerTemplateSchema, type TrainerTemplateInput } from "../schemas";
import type { TrainerContext } from "./profiles";

export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  level: Experience;
  goal: Goal;
  shared: boolean;
  days: number;
  exercises: number;
  mine: boolean;
  ownerName: string | null;
  updatedAt: Date;
}

export interface TemplateDetail extends Omit<TemplateSummary, "days" | "exercises"> {
  days: (RoutineDay & { dayName: string })[];
  /** Exercise names for every id in the days. */
  names: Record<string, string>;
  canEdit: boolean;
}

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

/**
 * Every exercise must be a shared-library exercise (owner NULL). A routine for a linked member
 * may also keep that member's own exercises (`memberUserId`): an adjusted routine still has them.
 */
export async function assertLibraryExercises(db: DbExecutor, days: RoutineDay[], memberUserId: string | null = null): Promise<void> {
  const ids = [...new Set(days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))];
  if (!ids.length) return;
  const found = await db
    .select({ id: exercises.id })
    .from(exercises)
    .where(and(inArray(exercises.id, ids), memberUserId ? or(isNull(exercises.ownerUserId), eq(exercises.ownerUserId, memberUserId)) : isNull(exercises.ownerUserId)));
  if (found.length !== ids.length) throw new UserFacingError("Usa ejercicios de la biblioteca: algunos no existen o son personales.");
}

const visibleCondition = (trainer: TrainerContext) =>
  or(
    eq(trainerTemplates.ownerUserId, trainer.userId),
    trainer.gymIds.length
      ? and(eq(trainerTemplates.shared, true), sql`${trainerTemplates.sharedGymIds} && array[${sql.join(
          trainer.gymIds.map((g) => sql`${g}`),
          sql`, `,
        )}]::text[]`)
      : sql`false`,
  );

export async function listTemplates(trainer: TrainerContext): Promise<TemplateSummary[]> {
  const rows = await getDb()
    .select({ template: trainerTemplates, ownerName: users.name })
    .from(trainerTemplates)
    .leftJoin(users, eq(users.id, trainerTemplates.ownerUserId))
    .where(visibleCondition(trainer))
    .orderBy(desc(trainerTemplates.updatedAt));
  return rows.map(({ template: t, ownerName }) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    level: t.level,
    goal: t.goal,
    shared: t.shared,
    days: t.days.length,
    exercises: t.days.reduce((n, d) => n + d.exercises.length, 0),
    mine: t.ownerUserId === trainer.userId,
    ownerName,
    updatedAt: t.updatedAt,
  }));
}

async function findVisible(trainer: TrainerContext, id: string, db: DbExecutor = getDb()): Promise<TrainerTemplateRow> {
  if (!isUuid(String(id))) throw new UserFacingError("Plantilla no encontrada.");
  const [row] = await db.select().from(trainerTemplates).where(eq(trainerTemplates.id, id)).limit(1);
  if (!row || !templateVisibleTo(row, { userId: trainer.userId, gymIds: trainer.gymIds })) throw new UserFacingError("Plantilla no encontrada.");
  return row;
}

async function findOwned(trainer: TrainerContext, id: string, db: DbExecutor = getDb()): Promise<TrainerTemplateRow> {
  const row = await findVisible(trainer, id, db);
  if (row.ownerUserId !== trainer.userId) throw new UserFacingError("Solo quien creó la plantilla puede cambiarla. Duplícala para editar tu copia.");
  return row;
}

export async function getTemplate(trainer: TrainerContext, id: string): Promise<TemplateDetail> {
  const db = getDb();
  const t = await findVisible(trainer, id, db);
  const ids = [...new Set(t.days.flatMap((d) => d.exercises.map((e) => e.exerciseId)))];
  const nameRows = ids.length ? await db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(inArray(exercises.id, ids)) : [];
  const [owner] = await db.select({ name: users.name }).from(users).where(eq(users.id, t.ownerUserId)).limit(1);
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    level: t.level,
    goal: t.goal,
    shared: t.shared,
    mine: t.ownerUserId === trainer.userId,
    ownerName: owner?.name ?? null,
    updatedAt: t.updatedAt,
    canEdit: t.ownerUserId === trainer.userId,
    days: [...t.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek).map((d) => ({ ...d, dayName: DAY_NAMES_ES[d.dayOfWeek] ?? "" })),
    names: Object.fromEntries(nameRows.map((r) => [r.id, r.name])),
  };
}

function sharedGymIdsFor(trainer: TrainerContext, shared: boolean): string[] {
  if (!shared) return [];
  if (!trainer.gymIds.length) throw new UserFacingError("Tu perfil de entrenador no tiene sedes: no puedes compartir plantillas.");
  return trainer.gymIds;
}

export async function createTemplate(trainer: TrainerContext, raw: TrainerTemplateInput): Promise<{ id: string }> {
  const input = trainerTemplateSchema.parse(raw);
  const db = getDb();
  const days = [...input.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  await assertLibraryExercises(db, days);
  const [row] = await db
    .insert(trainerTemplates)
    .values({ ...input, days, ownerUserId: trainer.userId, sharedGymIds: sharedGymIdsFor(trainer, input.shared) })
    .returning({ id: trainerTemplates.id });
  if (!row) throw new Error("Template insert returned no row");
  return row;
}

export async function updateTemplate(trainer: TrainerContext, id: string, raw: TrainerTemplateInput): Promise<void> {
  const input = trainerTemplateSchema.parse(raw);
  const db = getDb();
  await findOwned(trainer, id, db);
  const days = [...input.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  await assertLibraryExercises(db, days);
  await db
    .update(trainerTemplates)
    .set({ ...input, days, sharedGymIds: sharedGymIdsFor(trainer, input.shared), updatedAt: new Date() })
    .where(and(eq(trainerTemplates.id, id), eq(trainerTemplates.ownerUserId, trainer.userId)));
}

/** Copies a visible template (own or shared) as a new personal template. */
export async function duplicateTemplate(trainer: TrainerContext, id: string): Promise<{ id: string }> {
  const db = getDb();
  const t = await findVisible(trainer, id, db);
  const [row] = await db
    .insert(trainerTemplates)
    .values({
      ownerUserId: trainer.userId,
      name: `${t.name} (copia)`.slice(0, 80),
      description: t.description,
      level: t.level,
      goal: t.goal,
      days: t.days,
      shared: false,
      sharedGymIds: [],
    })
    .returning({ id: trainerTemplates.id });
  if (!row) throw new Error("Template insert returned no row");
  return row;
}

export async function deleteTemplate(trainer: TrainerContext, id: string): Promise<void> {
  const db = getDb();
  await findOwned(trainer, id, db);
  await db.delete(trainerTemplates).where(and(eq(trainerTemplates.id, id), eq(trainerTemplates.ownerUserId, trainer.userId)));
}

/** A visible template's days for assigning (the trainer may tweak them before sending). */
export async function templateForAssignment(trainer: TrainerContext, id: string): Promise<TrainerTemplateRow> {
  return findVisible(trainer, id);
}
