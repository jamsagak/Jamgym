/**
 * Users, access rules and invitations. Who may use the app:
 * - the owner user (the single-user era's data lives there),
 * - anyone whose email is in ADMIN_EMAILS (admins),
 * - anyone with a row in `invites`,
 * - in local development without auth configured, any test user.
 */
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { invites, users, type UserRow } from "@/db/schema";
import { isAdminEmail, isDevLoginEnabled, isValidEmail, normalizeEmail } from "@/lib/auth";
import { UserFacingError } from "../errors";
import { ensureOwnerUser } from "./owner";

export { ensureOwnerUser };

/** The signed-in person as the app sees it (never built from client input). */
export interface AppUser {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  /** Public handle for friends ("" only before the first request assigns one). */
  username: string;
  isOwner: boolean;
  isAdmin: boolean;
  coachDisabled: boolean;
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
    coachDisabled: row.coachDisabled,
  };
}

export async function getUserById(id: string, db: DbExecutor = getDb()): Promise<UserRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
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

/**
 * Re-checked on every request (sessions are JWTs): removing an invite revokes access
 * on the next page load even though the session cookie is still valid.
 */
export async function hasAccess(user: UserRow, db: DbExecutor = getDb()): Promise<boolean> {
  if (user.isOwner || isAdminEmail(user.email)) return true;
  if (isDevLoginEnabled()) return true;
  return user.email ? isEmailAllowed(user.email, db) : false;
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
  user: { id: string; name: string | null; image: string | null; coachDisabled: boolean } | null;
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
      coachDisabled: users.coachDisabled,
    })
    .from(invites)
    .leftJoin(users, sql`lower(${users.email}) = ${invites.email}`)
    .orderBy(asc(invites.createdAt));
  return rows.map(({ userId, name, image, coachDisabled, ...invite }) => ({
    ...invite,
    user: userId ? { id: userId, name, image, coachDisabled: coachDisabled ?? false } : null,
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

/** Turns the AI coach off/on for an invited user (cost control). Admins cannot be limited. */
export async function setCoachDisabled(actor: AppUser, userId: string, disabled: boolean): Promise<void> {
  requireAdmin(actor);
  const target = await getUserById(userId);
  if (!target) throw new UserFacingError("Usuario no encontrado.");
  if (toAppUser(target).isAdmin) throw new UserFacingError("No se puede desactivar el coach de un administrador.");
  await getDb().update(users).set({ coachDisabled: disabled }).where(eq(users.id, target.id));
}
