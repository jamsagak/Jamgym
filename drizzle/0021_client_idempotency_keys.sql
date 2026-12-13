-- Idempotent training logs: a retried save (lost response, offline queue) never duplicates a
-- workout, its sets or the XP they earn. Additive: nullable columns (existing rows keep NULL,
-- and NULLs are distinct in a unique index, so old data never conflicts) and unique indexes.
-- workouts.client_session_id: the guided session (or manual form submission) that created it.
-- strength_sets / cardio_logs.client_key: the entry's key inside that session.
ALTER TABLE "cardio_logs" ADD COLUMN IF NOT EXISTS "client_key" text;--> statement-breakpoint
ALTER TABLE "strength_sets" ADD COLUMN IF NOT EXISTS "client_key" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "client_session_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cardio_logs_workout_client_key_idx" ON "cardio_logs" USING btree ("workout_id","client_key");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "strength_sets_workout_client_key_idx" ON "strength_sets" USING btree ("workout_id","client_key");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "workouts_user_client_session_idx" ON "workouts" USING btree ("user_id","client_session_id");
