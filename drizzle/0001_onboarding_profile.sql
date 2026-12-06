CREATE TYPE "public"."activity_level" AS ENUM('sedentary', 'light', 'moderate', 'active', 'very_active');--> statement-breakpoint
CREATE TYPE "public"."equipment_access" AS ENUM('full_gym', 'basic_gym', 'home_dumbbells', 'bodyweight');--> statement-breakpoint
CREATE TYPE "public"."sex" AS ENUM('male', 'female');--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "birth_year" integer;--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "sex" "sex";--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "height_cm" numeric(4, 1);--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "body_fat_pct" numeric(4, 1);--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "activity_level" "activity_level";--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "training_days" integer[];--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "session_minutes" integer;--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "equipment_access" "equipment_access";--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "injuries" text;--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "onboarding_completed_at" timestamp with time zone;