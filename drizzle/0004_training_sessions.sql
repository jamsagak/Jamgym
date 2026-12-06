ALTER TABLE "cardio_logs" ADD COLUMN "logged_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "strength_sets" ADD COLUMN "logged_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Existing rows were written together with their workout: backfill from it so "undo last log" keeps working.
UPDATE "strength_sets" s SET "logged_at" = w."created_at" FROM "workouts" w WHERE w."id" = s."workout_id";--> statement-breakpoint
UPDATE "cardio_logs" c SET "logged_at" = w."created_at" FROM "workouts" w WHERE w."id" = c."workout_id";
