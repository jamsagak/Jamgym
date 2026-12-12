/**
 * Usernames and display names. Every user gets a generated username the first time
 * the app resolves them (existing users were backfilled by migration 0010_friends);
 * they can choose their own from Perfil (first change free, then once per 30 days).
 */
import { randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, type DbExecutor } from "@/db/client";
import { users, type UserRow } from "@/db/schema";
import {
  normalizeUsername,
  usernameBase,
  usernameCandidates,
  usernameChangeWaitDays,
  validateDisplayName,
  validateUsername,
} from "@/domain/username";
import { UserFacingError } from "../errors";

async function usernameTaken(db: DbExecutor, username: string, exceptUserId?: string): Promise<boolean> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.username}) = ${username}`)
    .limit(1);
  return !!row && row.id !== exceptUserId;
}

/** Assigns a generated username when the user has none yet; returns the user's username. */
export async function ensureUsername(user: Pick<UserRow, "id" | "name" | "username">, db: DbExecutor = getDb()): Promise<string> {
  if (user.username) return user.username;
  const base = usernameBase(user.name);
  for (const candidate of usernameCandidates(base, 12)) {
    if (await usernameTaken(db, candidate)) continue;
    try {
      const [updated] = await db
        .update(users)
        .set({ username: candidate })
        .where(and(eq(users.id, user.id), isNull(users.username)))
        .returning({ username: users.username });
      if (updated?.username) return updated.username;
      // Someone (a concurrent request) assigned one meanwhile: read it.
      const [current] = await db.select({ username: users.username }).from(users).where(eq(users.id, user.id)).limit(1);
      if (current?.username) return current.username;
    } catch (error) {
      // Unique violation (another user took it concurrently): try the next candidate.
      if ((error as { code?: string }).code !== "23505") throw error;
    }
  }
  throw new Error("Could not generate a unique username");
}

export interface AccountIdentity {
  username: string;
  displayName: string | null;
  /** Days until the username can be changed again (0 = now). */
  usernameWaitDays: number;
}

export async function getAccountIdentity(userId: string, now: Date = new Date()): Promise<AccountIdentity> {
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!row) throw new UserFacingError("Usuario no encontrado.");
  return {
    username: await ensureUsername(row, db),
    displayName: row.name,
    usernameWaitDays: usernameChangeWaitDays(row.usernameChangedAt, now),
  };
}

/** Changes the username (unique, case-insensitive). The first change is free, then once per 30 days. */
export async function changeUsername(userId: string, raw: string, now: Date = new Date()): Promise<string> {
  const check = validateUsername(String(raw ?? ""));
  if (!check.ok) throw new UserFacingError(check.error);
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!row) throw new UserFacingError("Usuario no encontrado.");
  if (row.username && normalizeUsername(row.username) === check.username) return check.username;
  const wait = usernameChangeWaitDays(row.usernameChangedAt, now);
  if (wait > 0) {
    throw new UserFacingError(`Ya cambiaste tu usuario hace poco. Podrás cambiarlo de nuevo en ${wait} ${wait === 1 ? "día" : "días"}.`);
  }
  if (await usernameTaken(db, check.username, userId)) throw new UserFacingError("Ese nombre de usuario ya está en uso.");
  try {
    await db.update(users).set({ username: check.username, usernameChangedAt: now }).where(eq(users.id, userId));
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new UserFacingError("Ese nombre de usuario ya está en uso.");
    throw error;
  }
  return check.username;
}

/** Changes the display name (users.name) shown to friends. */
export async function changeDisplayName(userId: string, raw: string): Promise<string> {
  const check = validateDisplayName(String(raw ?? ""));
  if (!check.ok) throw new UserFacingError(check.error);
  await getDb().update(users).set({ name: check.name }).where(eq(users.id, userId));
  return check.name;
}

// ---------------------------------------------------------------------------
// Personal invite link (/amigos/agregar/<token>)
// ---------------------------------------------------------------------------

const newToken = () => randomBytes(18).toString("base64url");
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** The user's invite token, created on first use. */
export async function getFriendInviteToken(userId: string): Promise<string> {
  const db = getDb();
  const [row] = await db.select({ token: users.friendInviteToken }).from(users).where(eq(users.id, userId)).limit(1);
  if (row?.token) return row.token;
  await db
    .update(users)
    .set({ friendInviteToken: newToken() })
    .where(and(eq(users.id, userId), isNull(users.friendInviteToken)));
  const [created] = await db.select({ token: users.friendInviteToken }).from(users).where(eq(users.id, userId)).limit(1);
  if (!created?.token) throw new Error("Invite token was not created");
  return created.token;
}

/** Replaces the invite token: links shared before stop working. */
export async function rotateFriendInviteToken(userId: string): Promise<string> {
  const token = newToken();
  await getDb().update(users).set({ friendInviteToken: token }).where(eq(users.id, userId));
  return token;
}

/** Owner of an invite token, or null (malformed or unknown). */
export async function findUserIdByInviteToken(token: string): Promise<string | null> {
  if (!TOKEN_RE.test(token)) return null;
  const [row] = await getDb().select({ id: users.id }).from(users).where(eq(users.friendInviteToken, token)).limit(1);
  return row?.id ?? null;
}

/** User id of a username (case-insensitive), or null. */
export async function findUserIdByUsername(raw: string, db: DbExecutor = getDb()): Promise<string | null> {
  const username = normalizeUsername(String(raw ?? ""));
  if (!/^[a-z0-9_.]{3,20}$/.test(username)) return null;
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.username}) = ${username}`)
    .limit(1);
  return row?.id ?? null;
}
