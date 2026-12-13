"use server";

/**
 * Friends, privacy, usernames and notifications. The acting user always comes from
 * the session (requireUser); request / notification ids and usernames received here
 * are authorized against that user by the services.
 */
import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
import { copyFriendRoutine, type CopyRoutineMode, type CopyRoutineResult } from "@/server/social/copyRoutine";
import {
  acceptFriendRequest,
  blockUser,
  cancelFriendRequest,
  declineFriendRequest,
  removeFriend,
  searchUsers,
  sendFriendRequest,
  sendFriendRequestByInvite,
  unblockUser,
  type SearchResult,
  type SendRequestResult,
} from "@/server/social/friends";
import { markAllNotificationsRead, markNotificationRead } from "@/server/social/notifications";
import { updatePrivacySettings, type UpdatePrivacyInput } from "@/server/social/privacy";
import { changeDisplayName, changeUsername, rotateFriendInviteToken } from "@/server/social/usernames";
import type { PrivacySettings } from "@/domain/privacy";
import { requireUser } from "@/server/users/currentUser";
import type { ActionResult } from "../actions";

async function run<T>(fn: (userId: string) => Promise<T>): Promise<ActionResult<T>> {
  const user = await requireUser();
  try {
    const data = await fn(user.id);
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export type PublicSearchResult = Omit<SearchResult, "userId">;

export async function searchUsersAction(query: string): Promise<ActionResult<PublicSearchResult[]>> {
  const user = await requireUser();
  try {
    const results = await searchUsers(user.id, String(query ?? ""));
    // Internal user ids never leave the server.
    return {
      ok: true,
      data: results.map((r) => ({ username: r.username, name: r.name, image: r.image, relation: r.relation, requestId: r.requestId })),
    };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function sendFriendRequestAction(username: string): Promise<ActionResult<SendRequestResult>> {
  return run((userId) => sendFriendRequest(userId, String(username ?? "")));
}

/** From a personal invite link: the token (not the username) names the person. */
export async function sendFriendRequestByInviteAction(token: string): Promise<ActionResult<SendRequestResult>> {
  return run((userId) => sendFriendRequestByInvite(userId, String(token ?? "")));
}

export async function acceptFriendRequestAction(requestId: string): Promise<ActionResult> {
  return run(async (userId) => void (await acceptFriendRequest(userId, String(requestId ?? ""))));
}

export async function declineFriendRequestAction(requestId: string): Promise<ActionResult> {
  return run(async (userId) => void (await declineFriendRequest(userId, String(requestId ?? ""))));
}

export async function cancelFriendRequestAction(requestId: string): Promise<ActionResult> {
  return run(async (userId) => void (await cancelFriendRequest(userId, String(requestId ?? ""))));
}

export async function removeFriendAction(username: string): Promise<ActionResult> {
  return run(async (userId) => void (await removeFriend(userId, String(username ?? ""))));
}

export async function blockUserAction(username: string): Promise<ActionResult> {
  return run(async (userId) => void (await blockUser(userId, String(username ?? ""))));
}

export async function unblockUserAction(username: string): Promise<ActionResult> {
  return run(async (userId) => void (await unblockUser(userId, String(username ?? ""))));
}

export async function copyFriendRoutineAction(username: string, mode: CopyRoutineMode): Promise<ActionResult<CopyRoutineResult>> {
  return run((userId) => copyFriendRoutine(userId, String(username ?? ""), mode === "inactive" ? "inactive" : "replace"));
}

export async function rotateInviteLinkAction(): Promise<ActionResult<string>> {
  return run((userId) => rotateFriendInviteToken(userId));
}

export async function changeUsernameAction(username: string): Promise<ActionResult<string>> {
  return run((userId) => changeUsername(userId, String(username ?? "")));
}

export async function changeDisplayNameAction(name: string): Promise<ActionResult<string>> {
  return run((userId) => changeDisplayName(userId, String(name ?? "")));
}

export async function updatePrivacyAction(input: UpdatePrivacyInput): Promise<ActionResult<PrivacySettings>> {
  return run((userId) => updatePrivacySettings(userId, input));
}

export async function markNotificationReadAction(notificationId: string): Promise<ActionResult> {
  return run(async (userId) => void (await markNotificationRead(userId, String(notificationId ?? ""))));
}

export async function markAllNotificationsReadAction(): Promise<ActionResult> {
  return run(async (userId) => void (await markAllNotificationsRead(userId)));
}
