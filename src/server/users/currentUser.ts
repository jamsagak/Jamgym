/**
 * The signed-in user for pages, server actions and route handlers. The user id always
 * comes from the verified session (never from client input); services receive it.
 */
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth, NOT_INVITED_PATH } from "@/auth";
import { authSecret, isAuthEnabled } from "@/lib/auth";
import { ensureUsername } from "../social/usernames";
import { ensureOwnerUser, getUserById, hasAccess, toAppUser, type AppUser } from "./service";

/** Every signed-in person has a username (generated on their first request after sign-up). */
async function withUsername(row: Parameters<typeof toAppUser>[0]): Promise<AppUser> {
  const username = row.username ?? (await ensureUsername(row));
  return toAppUser({ ...row, username });
}

export type CurrentUser = { status: "ok"; user: AppUser } | { status: "anonymous" } | { status: "no-access" };

/** Resolves the session once per request. */
export const resolveCurrentUser = cache(async (): Promise<CurrentUser> => {
  // Without any secret (no auth configured at all) there can be no session cookie.
  const session = authSecret() ? await auth() : null;
  const id = session?.user?.id;
  if (id) {
    const row = await getUserById(id);
    if (!row) return { status: "no-access" };
    return (await hasAccess(row)) ? { status: "ok", user: await withUsername(row) } : { status: "no-access" };
  }
  // No auth configured (local development): everything runs as the owner user.
  if (!isAuthEnabled()) return { status: "ok", user: await withUsername(await ensureOwnerUser()) };
  return { status: "anonymous" };
});

/** The current user or null (route handlers answer 401 themselves). */
export async function getCurrentUser(): Promise<AppUser | null> {
  const current = await resolveCurrentUser();
  return current.status === "ok" ? current.user : null;
}

/** The current user; redirects to /login or the "no invitation" page otherwise. */
export async function requireUser(): Promise<AppUser> {
  const current = await resolveCurrentUser();
  if (current.status === "ok") return current.user;
  redirect(current.status === "no-access" ? NOT_INVITED_PATH : "/login");
}

export async function requireAdmin(): Promise<AppUser> {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/perfil");
  return user;
}
