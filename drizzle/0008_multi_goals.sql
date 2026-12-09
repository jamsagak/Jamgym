ALTER TABLE "athlete_profile" ADD COLUMN "goals" text[];--> statement-breakpoint
-- Existing profiles had a single goal: it becomes their one-item goal list.
UPDATE "athlete_profile" SET "goals" = ARRAY["goal"::text] WHERE "goals" IS NULL;
