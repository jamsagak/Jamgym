/**
 * Trainer role. Granted automatically when the signed-in email resolves (TNT
 * staff/resolve-email) to an active staff user with role "trainer"; re-verified at
 * every sign-in and at least every 24 h (getTrainerContext); revoked when TNT says
 * the person is no longer an active trainer. Admins can grant/revoke it manually for
 * testing (source "admin", never touched by the TNT sync). An admin revoke also sets
 * source "admin", so a revoked TNT trainer is not re-granted at the next sign-in: only
 * an explicit admin grant brings the role back.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { trainerProfiles, users, type TrainerProfileRow } from "@/db/schema";
import { staffGrantsTrainer, trainerRoleState, withinOfflineGrace } from "@/domain/trainerAccess";
import { normalizeEmail } from "@/lib/auth";
import { UserFacingError } from "../errors";
import { memoizePoolRead } from "../requestMemo";
import { getTntGateway } from "../tnt/gateway";
import { isTntError, type TntStaff } from "../tnt/port";
import type { AppUser } from "../users/service";

export interface TrainerContext {
  userId: string;
  tntStaffId: string | null;
  gymIds: string[];
  external: boolean;
  displayName: string;
  source: "tnt" | "admin";
}

export async function getTrainerProfileRow(userId: string, db: DbExecutor = getDb()): Promise<TrainerProfileRow | null> {
  const [row] = await db.select().from(trainerProfiles).where(eq(trainerProfiles.userId, userId)).limit(1);
  return row ?? null;
}

/**
 * Applies TNT's staff record to the trainer role: grants (or refreshes) it for an
 * active trainer, revokes a TNT-granted role otherwise. Manual (admin) grants stay, and
 * a role an admin revoked stays revoked.
 */
export async function syncTrainerFromStaff(userId: string, staff: TntStaff | null, db: DbExecutor = getDb(), now: Date = new Date()): Promise<void> {
  const current = await getTrainerProfileRow(userId, db);
  if (current?.source === "admin" && current.revokedAt) return;
  if (staffGrantsTrainer(staff)) {
    const values = {
      tntStaffId: staff!.id,
      gymIds: staff!.gymIds,
      external: staff!.external,
      displayName: staff!.displayName || null,
      source: "tnt" as const,
      verifiedAt: now,
      revokedAt: null,
    };
    await db
      .insert(trainerProfiles)
      .values({ userId, grantedAt: now, ...values })
      .onConflictDoUpdate({
        target: trainerProfiles.userId,
        // A revoked → re-granted role starts a new grant.
        set: current?.revokedAt ? { ...values, grantedAt: now } : values,
      });
    return;
  }
  if (current && current.source === "tnt" && !current.revokedAt) {
    await db.update(trainerProfiles).set({ revokedAt: now }).where(eq(trainerProfiles.userId, userId));
  }
}

/** Re-verifies the role with TNT now. Returns false when TNT could not answer (nothing changes then). */
export async function reverifyTrainer(userId: string, email: string, db: DbExecutor = getDb(), now: Date = new Date()): Promise<boolean> {
  let staff: TntStaff | null;
  try {
    staff = await getTntGateway().resolveStaffByEmail(normalizeEmail(email));
  } catch (error) {
    if (isTntError(error, "not_found")) staff = null;
    else return false;
  }
  await syncTrainerFromStaff(userId, staff, db, now);
  return true;
}

const toContext = (row: TrainerProfileRow, name: string | null): TrainerContext => ({
  userId: row.userId,
  tntStaffId: row.tntStaffId,
  gymIds: row.gymIds,
  external: row.external,
  displayName: row.displayName || name || "Entrenador",
  source: row.source,
});

/**
 * The trainer context of `user`, or null when they are not (or no longer) a trainer.
 * Re-verifies with TNT when the last check is older than 24 h; if TNT is down the role
 * keeps working for up to 72 h after the last verification.
 */
export async function getTrainerContext(user: Pick<AppUser, "id" | "email" | "name">, now: Date = new Date()): Promise<TrainerContext | null> {
  const db = getDb();
  let row = await getTrainerProfileRow(user.id, db);
  if (!row) return null;
  const state = trainerRoleState(row, now);
  if (state === "revoked" || state === "none") return null;
  if (state === "needs_reverify") {
    const answered = user.email ? await reverifyTrainer(user.id, user.email, db, now) : false;
    if (!answered) return withinOfflineGrace(row, now) ? toContext(row, user.name) : null;
    row = await getTrainerProfileRow(user.id, db);
    if (!row || row.revokedAt) return null;
  }
  return toContext(row, user.name);
}

/**
 * Cheap "show the trainer shortcut?" check for the top bar: the local trainer_profiles row only
 * (never TNT; memoised per request). True while the role is not revoked, also when it is due for
 * re-verification: /entrenador re-verifies with TNT on open and hides itself if TNT revoked it.
 */
export const hasTrainerRole = memoizePoolRead(async (db: DbExecutor, userId: string): Promise<boolean> => {
  const state = trainerRoleState(await getTrainerProfileRow(userId, db), new Date());
  return state === "active" || state === "needs_reverify";
});

export async function requireTrainer(user: Pick<AppUser, "id" | "email" | "name">): Promise<TrainerContext> {
  const context = await getTrainerContext(user);
  if (!context) throw new UserFacingError("Esta sección es solo para entrenadores de TNT.");
  return context;
}

// ---------------------------------------------------------------------------
// Manual grants (admins, for testing)
// ---------------------------------------------------------------------------

export interface TrainerListItem {
  userId: string;
  name: string | null;
  email: string | null;
  source: "tnt" | "admin";
  tntStaffId: string | null;
  gymIds: string[];
  active: boolean;
}

function requireAdmin(actor: AppUser): void {
  if (!actor.isAdmin) throw new UserFacingError("Solo un administrador puede gestionar entrenadores.");
}

export async function listTrainers(actor: AppUser): Promise<TrainerListItem[]> {
  requireAdmin(actor);
  const rows = await getDb()
    .select({ profile: trainerProfiles, name: users.name, email: users.email })
    .from(trainerProfiles)
    .innerJoin(users, eq(users.id, trainerProfiles.userId))
    .orderBy(asc(trainerProfiles.grantedAt));
  return rows.map(({ profile, name, email }) => ({
    userId: profile.userId,
    name,
    email,
    source: profile.source,
    tntStaffId: profile.tntStaffId,
    gymIds: profile.gymIds,
    active: !profile.revokedAt,
  }));
}

const GYM_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Grants the trainer role by hand to a registered user (by email), optionally with a TNT staff id and sede ids. */
export async function grantTrainerManually(
  actor: AppUser,
  input: { email: string; tntStaffId?: string | null; gymIds?: string[] },
): Promise<void> {
  requireAdmin(actor);
  const email = normalizeEmail(String(input.email ?? ""));
  const db = getDb();
  const [target] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (!target) throw new UserFacingError("Esa persona todavía no ha entrado en la app.");
  const gymIds = (input.gymIds ?? []).map((g) => String(g).trim()).filter(Boolean);
  if (gymIds.some((g) => !GYM_ID_RE.test(g))) throw new UserFacingError("Ids de sede no válidos.");
  const staffId = input.tntStaffId?.trim() || null;
  if (staffId && !GYM_ID_RE.test(staffId)) throw new UserFacingError("Id de staff no válido.");
  const now = new Date();
  const values = { tntStaffId: staffId, gymIds, external: false, displayName: null, source: "admin" as const, verifiedAt: now, revokedAt: null };
  await db
    .insert(trainerProfiles)
    .values({ userId: target.id, grantedAt: now, ...values })
    .onConflictDoUpdate({ target: trainerProfiles.userId, set: { ...values, grantedAt: now } });
}

/** Revokes the role. Marked as an admin decision (source "admin"): the TNT sync never re-grants it. */
export async function revokeTrainer(actor: AppUser, userId: string): Promise<void> {
  requireAdmin(actor);
  if (!/^[0-9a-f-]{36}$/i.test(String(userId))) throw new UserFacingError("Entrenador no encontrado.");
  const updated = await getDb()
    .update(trainerProfiles)
    .set({ revokedAt: new Date(), source: "admin" })
    .where(and(eq(trainerProfiles.userId, userId), isNull(trainerProfiles.revokedAt)))
    .returning({ userId: trainerProfiles.userId });
  if (!updated.length) throw new UserFacingError("Entrenador no encontrado.");
}
