import { desc } from "drizzle-orm";
import { getDb } from "@/db/client";
import { chatMessages, type ChatMessageRow } from "@/db/schema";

export async function saveChatMessage(role: "user" | "assistant", content: string): Promise<ChatMessageRow> {
  const [row] = await getDb().insert(chatMessages).values({ role, content }).returning();
  if (!row) throw new Error("Chat insert returned no row");
  return row;
}

/** Last `limit` messages in chronological order. */
export async function getRecentChatMessages(limit = 20): Promise<ChatMessageRow[]> {
  const rows = await getDb()
    .select()
    .from(chatMessages)
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
    .limit(limit);
  return rows.reverse();
}

