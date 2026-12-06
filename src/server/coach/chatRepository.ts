import { and, desc, eq, gte } from "drizzle-orm";
import { getDb } from "@/db/client";
import { chatMessages, type ChatMessageRow } from "@/db/schema";

export async function saveChatMessage(userId: string, role: "user" | "assistant", content: string): Promise<ChatMessageRow> {
  const [row] = await getDb().insert(chatMessages).values({ userId, role, content }).returning();
  if (!row) throw new Error("Chat insert returned no row");
  return row;
}

/** The user's last `limit` messages in chronological order. */
export async function getRecentChatMessages(userId: string, limit = 20): Promise<ChatMessageRow[]> {
  const rows = await getDb()
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.userId, userId))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(limit);
  return rows.reverse();
}

/** When the user sent each message to the coach since `since` (daily limit). */
export async function getUserMessageTimesSince(userId: string, since: Date): Promise<Date[]> {
  const rows = await getDb()
    .select({ createdAt: chatMessages.createdAt })
    .from(chatMessages)
    .where(and(eq(chatMessages.userId, userId), eq(chatMessages.role, "user"), gte(chatMessages.createdAt, since)));
  return rows.map((r) => r.createdAt);
}
