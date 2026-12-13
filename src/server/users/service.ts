/**
 * Users, access rules and invitations. Who may use the app:
 * - the owner user (the single-user era's data lives there),
 * - anyone whose email is in ADMIN_EMAILS (admins),
 * - anyone with a row in `invites`,
 * - people linked to a TNT member, and trainers,
 * - a Google email TNT resolves to an active member or active staff (tnt/identity.ts),
 * - in local development without auth configured, any test user.
 */
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { invites, tntMemberLinks, trainerProfiles, users, type UserRow } from "@/db/schema";
import { hasCoachEntitlement, parseCoachAccess, type CoachAccess } from "@/domain/coachEntitlement";
import { isAdminEmail, isDevLoginEnabled, isValidEmail, normalizeEmail } from "@/lib/auth";
import { UserFacingError } from "../errors";
import { tntGateForEmail, type TntGateDecision } from "../tnt/identity";
import { ensureOwnerUser } from "./owner";

export { ensureOwnerUser };

/** The signed-in person as the app sees it (never built from client input). */
export interface AppUser {
  id: string;
  name: string | null;
  email: string | null;
  /** The picture shown for this person (custom avatar → Google photo; resolved by currentUser). */
  image: string | null;
  /** Public handle for friends ("" only before the first request assigns one). */
  username: string;
  isOwner: boolean;
  isAdmin: boolean;
  /** Coach entitlement (users.coach_access); check it with hasCoachEntitlement / coachEntitled. */
  coachAccess: CoachAccess;
}

export function toAppUser(row: UserRow): AppUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    image: row.image,
    username: row.username ?? "",
    isOwner: row.isOwner,
    isAdmin: row.isOwner || isAdminEmail(row.email),
    coachAccess: parseCoachAccess(row.coachAccess),
  };
}

/** Whether this person may use the AI coach (the single entry point; see domain/coachEntitlement.ts). */
export const coachEntitled = (user: Pick<AppUser, "coachAccess" | "isAdmin">): boolean => hasCoachEntitlement(user);

export async function getUserById(id: string, db: DbExecutor = getDb()): Promise<UserRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

/**
 * The account with this email, matched case-insensitively (an exact match first, then the
 * oldest), so a differently-cased address never ends up as a second account.
 */
export async function getUserByEmail(email: string, db: DbExecutor = getDb()): Promise<UserRow | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const [row] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${normalized}`)
    .orderBy(desc(sql`${users.email} = ${normalized}`), asc(users.createdAt))
    .limit(1);
  return row ?? null;
}

/**
 * Owner linking: the first ADMIN_EMAILS person who signs in with Google takes over the
 * owner user (which has no email yet) instead of getting a new, empty user, so the
 * owner keeps all the existing data. Returns null when it does not apply.
 */
export async function claimOwnerUser(
  profile: { email?: string | null; name?: string | null; image?: string | null; emailVerified?: Date | null },
  db: DbExecutor = getDb(),
): Promise<UserRow | null> {
  if (!profile.email || !isAdminEmail(profile.email)) return null;
  await ensureOwnerUser(db);
  const [claimed] = await db
    .update(users)
    .set({
      email: profile.email,
      name: profile.name ?? null,
      image: profile.image ?? null,
      emailVerified: profile.emailVerified ?? null,
    })
    .where(and(eq(users.isOwner, true), isNull(users.email)))
    .returning();
  return claimed ?? null;
}

/** Google sign-in gate: admins, the claimed owner and invited emails. */
export async function isEmailAllowed(email: string, db: DbExecutor = getDb()): Promise<boolean> {
  if (isAdminEmail(email)) return true;
  const normalized = normalizeEmail(email);
  const [invite] = await db.select({ id: invites.id }).from(invites).where(eq(invites.email, normalized)).limit(1);
  if (invite) return true;
  const [owner] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isOwner, true), sql`lower(${users.email}) = ${normalized}`))
    .limit(1);
  return !!owner;
}

/** People already in through TNT: an active member link or an active trainer role. */
async function hasTntStanding(userId: string, db: DbExecutor): Promise<boolean> {
  const [[link], [trainer]] = await Promise.all([
    db
      .select({ id: tntMemberLinks.id })
      .from(tntMemberLinks)
      .where(and(eq(tntMemberLinks.userId, userId), isNull(tntMemberLinks.revokedAt)))
      .limit(1),
    db
      .select({ userId: trainerProfiles.userId })
      .from(trainerProfiles)
      .where(and(eq(trainerProfiles.userId, userId), isNull(trainerProfiles.revokedAt)))
      .limit(1),
  ]);
  return !!link || !!trainer;
}

/**
 * Google sign-in gate with TNT: invited emails, admins and the owner first (never
 * depend on TNT), then existing users linked to TNT or trainers, then TNT itself
 * (active member or staff). "unavailable" = TNT could not answer for an unknown email:
 * the caller denies (fail closed).
 */
export async function signInDecision(email: string, db: DbExecutor = getDb()): Promise<TntGateDecision> {
  if (await isEmailAllowed(email, db)) return "allowed";
  const [existing] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${normalizeEmail(email)}`).limit(1);
  if (existing && (await hasTntStanding(existing.id, db))) return "allowed";
  return tntGateForEmail(email, db);
}

/**
 * Re-checked on every request (sessions are JWTs): removing an invite revokes access
 * on the next page load even though the session cookie is still valid.
 */
export async function hasAccess(user: UserRow, db: DbExecutor = getDb()): Promise<boolean> {
  if (user.isOwner || isAdminEmail(user.email)) return true;
  if (isDevLoginEnabled()) return true;
  if (!user.email) return false;
  if (await isEmailAllowed(user.email, db)) return true;
  if (await hasTntStanding(user.id, db)) return true;
  return (await tntGateForEmail(user.email, db)) === "allowed";
}

/** Marks the invite of `email` as accepted (first successful sign-in). */
export async function markInviteAccepted(email: string, db: DbExecutor = getDb()): Promise<void> {
  await db
    .update(invites)
    .set({ acceptedAt: new Date() })
    .where(and(eq(invites.email, normalizeEmail(email)), isNull(invites.acceptedAt)));
}

/** Development-only test users (see isDevLoginEnabled). */
export async function findOrCreateUserByEmail(email: string, db: DbExecutor = getDb()): Promise<UserRow> {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) throw new UserFacingError("Escribe un email válido.");
  await db.insert(users).values({ email: normalized, name: normalized.split("@")[0] }).onConflictDoNothing({ target: users.email });
  const [row] = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  if (!row) throw new Error("User insert returned no row");
  return row;
}

// ---------------------------------------------------------------------------
// Invitations (admins only: callers pass the acting user, checked here)
// ---------------------------------------------------------------------------

export interface InviteView {
  id: string;
  email: string;
  createdAt: Date;
  acceptedAt: Date | null;
  /** Present once the invited person signed in. */
  user: { id: string; name: string | null; image: string | null; coachAccess: CoachAccess } | null;
}

function requireAdmin(actor: AppUser): void {
  if (!actor.isAdmin) throw new UserFacingError("Solo un administrador puede gestionar invitaciones.");
}

export async function listInvites(actor: AppUser): Promise<InviteView[]> {
  requireAdmin(actor);
  const rows = await getDb()
    .select({
      id: invites.id,
      email: invites.email,
      createdAt: invites.createdAt,
      acceptedAt: invites.acceptedAt,
      userId: users.id,
      name: users.name,
      image: users.image,
      coachAccess: users.coachAccess,
    })
    .from(invites)
    .leftJoin(users, sql`lower(${users.email}) = ${invites.email}`)
    .orderBy(asc(invites.createdAt));
  return rows.map(({ userId, name, image, coachAccess, ...invite }) => ({
    ...invite,
    user: userId ? { id: userId, name, image, coachAccess: parseCoachAccess(coachAccess) } : null,
  }));
}

export async function addInvite(actor: AppUser, rawEmail: string): Promise<InviteView> {
  requireAdmin(actor);
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) throw new UserFacingError("Escribe un email válido.");
  if (isAdminEmail(email)) throw new UserFacingError("Ese email ya es administrador: no necesita invitación.");
  const db = getDb();
  const [created] = await db.insert(invites).values({ email, invitedBy: actor.id }).onConflictDoNothing().returning();
  if (!created) throw new UserFacingError("Ese email ya está invitado.");
  return { ...created, user: null };
}

/** Removes the invitation (access ends on the next request). The person's data is kept. */
export async function removeInvite(actor: AppUser, inviteId: string): Promise<void> {
  requireAdmin(actor);
  if (!/^[0-9a-f-]{36}$/i.test(inviteId)) throw new UserFacingError("Invitación no encontrada.");
  const deleted = await getDb().delete(invites).where(eq(invites.id, inviteId)).returning({ id: invites.id });
  if (!deleted.length) throw new UserFacingError("Invitación no encontrada.");
}

/** Someone who uses the app without an invitation (TNT member or staff, linked member, trainer). */
export interface UninvitedUserView {
  id: string;
  name: string | null;
  email: string | null;
  /** Why they have access, for the admin list. */
  via: "tnt_link" | "trainer" | "tnt";
  coachAccess: CoachAccess;
}

/**
 * People without an invite row who signed in anyway (through TNT, as a linked member
 * or as a trainer), so admins can switch their coach off too. Admins are left out
 * (their coach cannot be limited). At most `limit` rows, by name.
 */
export async function listUninvitedUsers(actor: AppUser, limit = 200): Promise<UninvitedUserView[]> {
  requireAdmin(actor);
  const rows = await getDb()
    .select({
      user: users,
      linked: sql<boolean>`exists (select 1 from ${tntMemberLinks} where ${tntMemberLinks.userId} = ${users.id} and ${tntMemberLinks.revokedAt} is null)`,
      trainer: sql<boolean>`exists (select 1 from ${trainerProfiles} where ${trainerProfiles.userId} = ${users.id} and ${trainerProfiles.revokedAt} is null)`,
    })
    .from(users)
    .where(sql`not exists (select 1 from ${invites} where ${invites.email} = lower(${users.email}))`)
    .orderBy(sql`coalesce(${users.name}, ${users.email})`)
    .limit(limit);
  return rows
    .filter(({ user }) => !toAppUser(user).isAdmin)
    .map(({ user, linked, trainer }): UninvitedUserView => ({
      id: user.id,
      name: user.name,
      email: user.email,
      via: trainer ? "trainer" : linked ? "tnt_link" : "tnt",
      coachAccess: parseCoachAccess(user.coachAccess),
    }));
}

/**
 * Sets a person's coach entitlement (cost control; later a paid add-on). Admins cannot
 * be limited. The legacy coach_disabled column is kept in sync for rollbacks.
 */
export async function setCoachAccess(actor: AppUser, userId: string, access: CoachAccess): Promise<void> {
  requireAdmin(actor);
  const target = await getUserById(userId);
  if (!target) throw new UserFacingError("Usuario no encontrado.");
  if (toAppUser(target).isAdmin) throw new UserFacingError("No se puede desactivar el coach de un administrador.");
  const value = parseCoachAccess(access);
  await getDb()
    .update(users)
    .set({ coachAccess: value, coachDisabled: value !== "granted" })
    .where(eq(users.id, target.id));
}
