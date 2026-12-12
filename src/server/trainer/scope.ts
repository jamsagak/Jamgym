/**
 * Trainer ↔ member scope and the audit trail.
 *
 * - TNT is the scope authority. A trainer reaches a member only through TNT's
 *   trainer/member-lookup, which follows the member's PLAN access (members may train
 *   at several sedes; the home sede alone grants nothing), the assigned trainer, or an
 *   external trainer's package. The allowed relationship is stored in trainer_members.
 * - Before every view or change the app asks TNT again. If TNT now says out of scope,
 *   access is denied, the relationship forgotten and a `scope_denied` audit row
 *   written. Only while TNT is unreachable does a relationship TNT confirmed in the
 *   last 24 h keep working.
 * - Every lookup of, view of, or change to a member's data appends a row to trainer_audit_log.
 */
import { and, eq, isNull } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { tntMemberLinks, trainerAuditLog, trainerMembers, type TrainerAuditAction } from "@/db/schema";
import { normalizeMemberCode } from "@/domain/tntLink";
import { trainerScopeDecision } from "@/domain/trainerAccess";
import { UserFacingError } from "../errors";
import { createRateLimiter } from "../rateLimit";
import { getTntGateway } from "../tnt/gateway";
import { isTntError, TntError, type TntTrainerMemberLookup } from "../tnt/port";
import type { TrainerContext } from "./profiles";

/** Request facts for the audit log (from headers; never from client input). */
export interface AuditMeta {
  ip: string | null;
  userAgent: string | null;
}

export const NO_META: AuditMeta = { ip: null, userAgent: null };

export async function writeTrainerAudit(
  db: DbExecutor,
  trainer: TrainerContext,
  entry: { tntMemberId: string; memberUserId: string | null; action: TrainerAuditAction; routineId?: string | null },
  meta: AuditMeta,
): Promise<void> {
  await db.insert(trainerAuditLog).values({
    trainerUserId: trainer.userId,
    tntStaffId: trainer.tntStaffId,
    memberUserId: entry.memberUserId,
    tntMemberId: entry.tntMemberId,
    action: entry.action,
    routineId: entry.routineId ?? null,
    ip: meta.ip?.slice(0, 64) ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });
}

/** The app user linked to a TNT member, if they linked the app. */
export async function linkedUserOf(db: DbExecutor, tntMemberId: string): Promise<string | null> {
  const [row] = await db
    .select({ userId: tntMemberLinks.userId })
    .from(tntMemberLinks)
    .where(and(eq(tntMemberLinks.tntMemberId, tntMemberId), isNull(tntMemberLinks.revokedAt)))
    .limit(1);
  return row?.userId ?? null;
}

function lookupErrorMessage(error: unknown): string {
  if (isTntError(error)) {
    switch (error.kind) {
      case "forbidden":
        return "TNT no te reconoce como entrenador activo.";
      case "not_found":
        // TNT answers the same for an unknown code and a member outside the trainer's scope.
        return "No encontramos un socio con ese código dentro de tu alcance.";
      case "rate_limited":
        return "Demasiadas búsquedas seguidas. Espera un momento.";
      case "disabled":
        return "La integración con TNT no está activa.";
      default:
        return "TNT no responde ahora mismo. Inténtalo en unos minutos.";
    }
  }
  return "No se pudo buscar al socio.";
}

const lookupLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

async function saveRelationship(db: DbExecutor, trainer: TrainerContext, member: TntTrainerMemberLookup, now: Date): Promise<void> {
  const values = {
    memberCode: member.code,
    displayName: member.displayName,
    homeGymName: member.homeGymName,
    membershipActive: member.membershipActive,
    accessGymNames: member.accessGymNames,
    verifiedAt: now,
  };
  await db
    .insert(trainerMembers)
    .values({ trainerUserId: trainer.userId, tntMemberId: member.id, ...values })
    .onConflictDoUpdate({ target: [trainerMembers.trainerUserId, trainerMembers.tntMemberId], set: values });
}

/**
 * Searches a member by code through TNT (scope enforced by TNT), stores the allowed
 * relationship and audits it as a "lookup" (TNT returned the member's name, sede and status).
 */
export async function lookupMemberByCode(
  trainer: TrainerContext,
  rawCode: string,
  meta: AuditMeta,
  now: Date = new Date(),
): Promise<TntTrainerMemberLookup> {
  const code = normalizeMemberCode(String(rawCode ?? ""));
  if (!code) throw new UserFacingError("Escribe el código de socio (letras y números).");
  if (!trainer.tntStaffId) throw new UserFacingError("Tu cuenta de entrenador no está vinculada a un usuario de TNT.");
  if (!lookupLimiter.hit(trainer.userId)) throw new UserFacingError("Demasiadas búsquedas seguidas. Espera un momento.");
  let member: TntTrainerMemberLookup;
  try {
    member = await getTntGateway().trainerMemberLookup({ staffId: trainer.tntStaffId, code });
  } catch (error) {
    throw new UserFacingError(lookupErrorMessage(error));
  }
  await getDb().transaction(async (tx) => {
    await saveRelationship(tx, trainer, member, now);
    await writeTrainerAudit(tx, trainer, { tntMemberId: member.id, memberUserId: await linkedUserOf(tx, member.id), action: "lookup" }, meta);
  });
  return member;
}

export interface MemberScope {
  tntMemberId: string;
  memberCode: string;
  displayName: string;
  homeGymName: string | null;
  membershipActive: boolean;
  /** Sedes the member's current membership may enter (TNT's plan access). */
  accessGymNames: string[];
  /** The member's app account, when they linked it. */
  memberUserId: string | null;
}

/** Message when TNT now says the member is out of the trainer's scope. */
export const OUT_OF_SCOPE_MESSAGE = "Este socio ya no está dentro de tu alcance en TNT.";

/**
 * Re-checks with TNT that `trainer` may open `tntMemberId` right now (see the module
 * comment). Throws a UserFacingError otherwise. Does not write the "view"/change audit
 * row (callers do, with the action they perform); a denial is audited here.
 */
export async function assertMemberScope(
  trainer: TrainerContext,
  tntMemberId: string,
  now: Date = new Date(),
  db: DbExecutor = getDb(),
  meta: AuditMeta = NO_META,
): Promise<MemberScope> {
  const id = String(tntMemberId ?? "").slice(0, 120);
  const [relationship] = await db
    .select()
    .from(trainerMembers)
    .where(and(eq(trainerMembers.trainerUserId, trainer.userId), eq(trainerMembers.tntMemberId, id)))
    .limit(1);
  if (!relationship) throw new UserFacingError("Busca al socio por su código antes de abrir su ficha.");
  if (!trainer.tntStaffId) throw new UserFacingError("Tu cuenta de entrenador no está vinculada a un usuario de TNT.");

  let fresh: TntTrainerMemberLookup | null = null;
  let lookup: "allowed" | "denied" | "unreachable";
  let failure: unknown = null;
  try {
    fresh = await getTntGateway().trainerMemberLookup({ staffId: trainer.tntStaffId, code: relationship.memberCode });
    // The code now resolves to someone else: not this member any more.
    lookup = fresh.id === id ? "allowed" : "denied";
    if (lookup === "denied") failure = new TntError("not_found", "trainer/member-lookup");
  } catch (error) {
    failure = error;
    lookup = isTntError(error, "forbidden") || isTntError(error, "not_found") ? "denied" : "unreachable";
  }

  const decision = trainerScopeDecision({ relationshipVerifiedAt: relationship.verifiedAt, lookup, now });
  if (decision === "denied") {
    // Outside any caller's transaction, so the denial is recorded even though we throw.
    const base = getDb();
    const memberUserId = await linkedUserOf(base, id);
    await base.transaction(async (tx) => {
      await tx.delete(trainerMembers).where(eq(trainerMembers.id, relationship.id));
      await writeTrainerAudit(tx, trainer, { tntMemberId: id, memberUserId, action: "scope_denied" }, meta);
    });
    throw new UserFacingError(isTntError(failure, "forbidden") ? lookupErrorMessage(failure) : OUT_OF_SCOPE_MESSAGE);
  }
  if (decision !== "allowed" && decision !== "allowed_cached") throw new UserFacingError(lookupErrorMessage(failure));

  let current = { ...relationship };
  if (decision === "allowed" && fresh) {
    await saveRelationship(db, trainer, fresh, now);
    current = { ...relationship, memberCode: fresh.code, displayName: fresh.displayName, homeGymName: fresh.homeGymName, membershipActive: fresh.membershipActive, accessGymNames: fresh.accessGymNames, verifiedAt: now };
  }

  return {
    tntMemberId: id,
    memberCode: current.memberCode,
    displayName: current.displayName,
    homeGymName: current.homeGymName,
    membershipActive: current.membershipActive,
    accessGymNames: current.accessGymNames,
    memberUserId: await linkedUserOf(db, id),
  };
}
