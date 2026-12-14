-- Indexes for the achievements foreign keys: undoing a workout cascades through workout_id and
-- deleting an exercise sets exercise_id to NULL, which without them scan the whole table. Additive.
CREATE INDEX IF NOT EXISTS "achievements_workout_idx" ON "achievements" USING btree ("workout_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "achievements_exercise_idx" ON "achievements" USING btree ("exercise_id");
