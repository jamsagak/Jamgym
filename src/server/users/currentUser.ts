/**
 * The signed-in user for pages, server actions and route handlers. The user id always
 * comes from the verified session (never from client input); services receive it.
 *
 * The membership gate (users/membershipGate.ts) is part of resolving the user, so it is
 * enforced server-side everywhere a user is needed: requireUser redirects a blocked
 * member to the blocking screen (pages and server actions), getCurrentUser returns
 * null, and API routes answer 403 through requireApiUser. The middleware cannot reach
 * the database, so it only checks the session.
 */
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth, NOT_INVITED_PATH } from "@/auth";
import type { MembershipBlockReason } from "@/domain/membershipGate";
import type { TntMembershipSnapshot } from "@/domain/tntMembership";
import { authSecret, isOpenAccessMode } from "@/lib/auth";
import { ensureUsername } from "../social/usernames";
import { displayImageOf } from "./avatars";
import { evaluateMembershipGate } from "./membershipGate";
import { ensureOwnerUser, getUserById, hasAccess, toAppUser, type AppUser } from "./service";

/** The blocking screen of members whose membership TNT does not consider current. */
export const MEMBERSHIP_BLOCKED_PATH = "/membresia-no-vigente";
/** Where people whose email is a TNT member must link their account first. */
export const LINK_REQUIRED_PATH = "/vincular";

/**
 * Every signed-in person has a username (generated on their first request after sign-up).
 * `image` is the picture the app shows for them (custom avatar → Google photo).
 */
async function withUsername(row: Parameters<typeof toAppUser>[0]): Promise<AppUser> {
  const [username, image] = await Promise.all([row.username ?? ensureUsername(row), displayImageOf(row.id, row.image)]);
  return { ...toAppUser({ ...row, username }), image };
}

export type CurrentUser =
  | { status: "ok"; user: AppUser }
  | { status: "anonymous" }
  | { status: "no-access" }
  /** Signed in and invited, but TNT says the membership is not current (or could not be verified). */
  | { status: "membership-blocked"; user: AppUser; reason: MembershipBlockReason; snapshot: TntMembershipSnapshot | null }
  /** Signed in through TNT as a member, not linked yet. */
  | { status: "link-required"; user: AppUser };

/** Resolves the session (and the membership gate) once per request. */
export const resolveCurrentUser = cache(async (): Promise<CurrentUser> => {
  // Without any secret (no auth configured at all) there can be no session cookie.
  const session = authSecret() ? await auth() : null;
  const id = session?.user?.id;
  let user: AppUser;
  if (id) {
    const row = await getUserById(id);
    if (!row || !(await hasAccess(row))) return { status: "no-access" };
    user = await withUsername(row);
  } else if (isOpenAccessMode()) {
    // No auth configured in local development: everything runs as the owner user. Outside
    // development a missing auth config is anonymous (the middleware also refuses to serve).
    user = await withUsername(await ensureOwnerUser());
  } else {
    return { status: "anonymous" };
  }

  const { decision, snapshot } = await evaluateMembershipGate(user);
  if (decision.access === "blocked") return { status: "membership-blocked", user, reason: decision.reason, snapshot };
  if (decision.access === "link_required") return { status: "link-required", user };
  return { status: "ok", user };
});

/** The current user allowed to use the app, or null (route handlers answer 401/403 themselves). */
export async function getCurrentUser(): Promise<AppUser | null> {
  const current = await resolveCurrentUser();
  return current.status === "ok" ? current.user : null;
}

/** Where a signed-in person who may not use the app yet is sent. */
function gatePath(current: CurrentUser): string {
  switch (current.status) {
    case "membership-blocked":
      return MEMBERSHIP_BLOCKED_PATH;
    case "link-required":
      return LINK_REQUIRED_PATH;
    case "no-access":
      return NOT_INVITED_PATH;
    default:
      return "/login";
  }
}

/**
 * The current user; redirects to /login, the "no invitation" page, the linking page or
 * the membership blocking screen otherwise. Server actions use it too (the redirect
 * aborts the action), so a blocked member cannot change anything.
 */
export async function requireUser(): Promise<AppUser> {
  const current = await resolveCurrentUser();
  if (current.status === "ok") return current.user;
  redirect(gatePath(current));
}

/**
 * For the few places a gated person still needs (the blocking screen and its re-check,
 * and the linking flow): the user whether or not the membership gate lets them in.
 */
export async function requireSignedInUser(): Promise<Extract<CurrentUser, { user: AppUser }>> {
  const current = await resolveCurrentUser();
  if (current.status === "ok" || current.status === "membership-blocked" || current.status === "link-required") return current;
  redirect(gatePath(current));
}

/**
 * API routes: the user, or the JSON error to return (401 without a usable session,
 * 403 `membership_inactive` / `link_required` when the membership gate blocks).
 */
export async function requireApiUser(): Promise<{ user: AppUser; response?: undefined } | { user?: undefined; response: NextResponse }> {
  const current = await resolveCurrentUser();
  switch (current.status) {
    case "ok":
      return { user: current.user };
    case "membership-blocked":
      return { response: NextResponse.json({ error: "membership_inactive", reason: current.reason }, { status: 403 }) };
    case "link-required":
      return { response: NextResponse.json({ error: "link_required" }, { status: 403 }) };
    default:
      return { response: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  }
}

/**
 * API routes a gated person still needs (turning their own phone notifications off): the
 * signed-in user whether or not the membership gate lets them in, or 401 without a usable session.
 */
export async function requireApiSignedInUser(): Promise<{ user: AppUser; response?: undefined } | { user?: undefined; response: NextResponse }> {
  const current = await resolveCurrentUser();
  if (current.status === "ok" || current.status === "membership-blocked" || current.status === "link-required") return { user: current.user };
  return { response: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
}

/** For redirecting route handlers (OAuth): the path a non-ok person is sent to, or null. */
export async function gateRedirectPath(): Promise<{ user: AppUser; path: null } | { user: null; path: string }> {
  const current = await resolveCurrentUser();
  return current.status === "ok" ? { user: current.user, path: null } : { user: null, path: gatePath(current) };
}

export async function requireAdmin(): Promise<AppUser> {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/perfil");
  return user;
}
