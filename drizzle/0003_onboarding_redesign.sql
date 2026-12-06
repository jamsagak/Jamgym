ALTER TYPE "public"."goal" ADD VALUE 'recomposition';--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "motivations" text[];--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "focus_areas" text[];--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "target_weight_kg" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "athlete_profile" ADD COLUMN "equipment" text[];