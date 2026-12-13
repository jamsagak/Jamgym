import { and, desc, eq, gt, gte, lt } from "drizzle-orm";
import { getDb } from "@/db/client";
import { chatMessages, users, type ChatMessageRow } from "@/db/schema";

export async function saveChatMessage(userId: string, role: "user" | "assistant", content: string): Promise<ChatMessageRow> {
  const [row] = await getDb().insert(chatMessages).values({ userId, role, content }).returning();
  if (!row) throw new Error("Chat insert returned no row");
  return row;
}

/** Coach messages are kept this long; older ones are deleted (pruneOldChatMessages). */
export const CHAT_RETENTION_DAYS = 90;

/**
 * The user's last `limit` messages of the CURRENT conversation, in chronological order:
 * only messages after "Nueva conversación" (users.coach_conversation_started_at) count.
 */
export async function getRecentChatMessages(userId: string, limit = 20): Promise<ChatMessageRow[]> {
  const since = await getCoachConversationStart(userId);
  const rows = await getDb()
    .select()
    .from(chatMessages)
    .where(since ? and(eq(chatMessages.userId, userId), gt(chatMessages.createdAt, since)) : eq(chatMessages.userId, userId))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(limit);
  return rows.reverse();
}

/** When the user's current coach conversation started (null = the whole stored history). */
export async function getCoachConversationStart(userId: string): Promise<Date | null> {
  const [row] = await getDb()
    .select({ startedAt: users.coachConversationStartedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.startedAt ?? null;
}

/**
 * "Nueva conversación": the chat and the coach's context start empty from now on. Older
 * messages are not shown or sent to the model, and are deleted once past retention.
 * The daily message limit is unaffected (it counts messages sent today).
 */
export async function startNewCoachConversation(userId: string, now: Date = new Date()): Promise<Date> {
  await getDb().update(users).set({ coachConversationStartedAt: now }).where(eq(users.id, userId));
  return now;
}

/** Deletes the user's coach messages older than the retention window (cheap: indexed per user). */
export async function pruneOldChatMessages(userId: string, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - CHAT_RETENTION_DAYS * 86_400_000);
  const deleted = await getDb()
    .delete(chatMessages)
    .where(and(eq(chatMessages.userId, userId), lt(chatMessages.createdAt, cutoff)))
    .returning({ id: chatMessages.id });
  return deleted.length;
}

/** When the user sent each message to the coach since `since` (daily limit). */
export async function getUserMessageTimesSince(userId: string, since: Date): Promise<Date[]> {
  const rows = await getDb()
    .select({ createdAt: chatMessages.createdAt })
    .from(chatMessages)
    .where(and(eq(chatMessages.userId, userId), eq(chatMessages.role, "user"), gte(chatMessages.createdAt, since)));
  return rows.map((r) => r.createdAt);
}
