/**
 * Coach conversations against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped): "Nueva conversación" hides earlier messages from the chat and the
 * coach's context, per user, and messages past the 90-day retention are deleted.
 */
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestUser, truncateTables } from "./helpers";

const TEST_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_URL)("coach conversations (real database)", () => {
  let closeDb: () => Promise<void>;
  let chat: typeof import("@/server/coach/chatRepository");
  let schema: typeof import("@/db/schema");
  let db: ReturnType<typeof import("@/db/client").getDb>;
  let a = "";
  let b = "";

  const insertAt = (userId: string, content: string, createdAt: Date, role: "user" | "assistant" = "user") =>
    db.insert(schema.chatMessages).values({ userId, role, content, createdAt });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    chat = await import("@/server/coach/chatRepository");
    schema = await import("@/db/schema");
  });

  beforeEach(async () => {
    await truncateTables();
    a = await createTestUser("member.a@example.com");
    b = await createTestUser("member.b@example.com");
  });

  afterAll(async () => {
    await closeDb();
  });

  it("without a new conversation, the whole recent history is the conversation", async () => {
    await insertAt(a, "uno", new Date("2026-12-01T10:00:00Z"));
    await insertAt(a, "dos", new Date("2026-12-02T10:00:00Z"), "assistant");
    expect(await chat.getCoachConversationStart(a)).toBeNull();
    expect((await chat.getRecentChatMessages(a, 50)).map((m) => m.content)).toEqual(["uno", "dos"]);
  });

  it("a new conversation hides earlier messages for that user only, and new ones show up", async () => {
    await insertAt(a, "viejo de A", new Date("2026-12-01T10:00:00Z"));
    await insertAt(b, "viejo de B", new Date("2026-12-01T10:00:00Z"));
    const startedAt = await chat.startNewCoachConversation(a, new Date("2026-12-05T10:00:00Z"));

    expect(await chat.getCoachConversationStart(a)).toEqual(startedAt);
    expect(await chat.getRecentChatMessages(a, 50)).toEqual([]);
    // B is untouched.
    expect((await chat.getRecentChatMessages(b, 50)).map((m) => m.content)).toEqual(["viejo de B"]);

    await insertAt(a, "nuevo de A", new Date("2026-12-06T10:00:00Z"));
    expect((await chat.getRecentChatMessages(a, 50)).map((m) => m.content)).toEqual(["nuevo de A"]);
    // The earlier messages are hidden, not deleted.
    const stored = await db.select().from(schema.chatMessages).where(eq(schema.chatMessages.userId, a));
    expect(stored).toHaveLength(2);
  });

  it("deletes only that user's messages older than 90 days", async () => {
    const now = new Date("2026-12-13T12:00:00Z");
    await insertAt(a, "de hace 120 días", new Date("2026-08-15T12:00:00Z"));
    await insertAt(a, "de hace 30 días", new Date("2026-11-13T12:00:00Z"));
    await insertAt(b, "de B hace 120 días", new Date("2026-08-15T12:00:00Z"));

    expect(await chat.pruneOldChatMessages(a, now)).toBe(1);
    expect((await chat.getRecentChatMessages(a, 50)).map((m) => m.content)).toEqual(["de hace 30 días"]);
    expect((await chat.getRecentChatMessages(b, 50)).map((m) => m.content)).toEqual(["de B hace 120 días"]);
    expect(chat.CHAT_RETENTION_DAYS).toBe(90);
  });
});
