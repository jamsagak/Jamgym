-- Coach "Nueva conversación": the chat and the coach context start from this time (NULL = whole history). Additive.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "coach_conversation_started_at" timestamp with time zone;
