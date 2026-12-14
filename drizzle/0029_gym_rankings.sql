-- Branch ("Tu sede") and global gym rankings in Juntos. Additive and idempotent: three nullable
-- columns and one index on tnt_membership_cache, one defaulted column on user_privacy, nothing
-- else changes. The home branch columns copy summary.homeGym out of the cached TNT snapshot so the
-- ranking groups members in SQL; the app keeps them up to date on every snapshot save. The
-- backfill only fills rows that have no branch yet, so running it again changes nothing.
ALTER TABLE "tnt_membership_cache" ADD COLUMN IF NOT EXISTS "home_gym_id" text;--> statement-breakpoint
ALTER TABLE "tnt_membership_cache" ADD COLUMN IF NOT EXISTS "home_gym_name" text;--> statement-breakpoint
ALTER TABLE "tnt_membership_cache" ADD COLUMN IF NOT EXISTS "home_gym_district" text;--> statement-breakpoint
ALTER TABLE "user_privacy" ADD COLUMN IF NOT EXISTS "show_in_gym_rankings" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tnt_membership_cache_home_gym_idx" ON "tnt_membership_cache" USING btree ("home_gym_id");--> statement-breakpoint
UPDATE "tnt_membership_cache"
SET
	"home_gym_id" = "summary" -> 'homeGym' ->> 'id',
	"home_gym_name" = "summary" -> 'homeGym' ->> 'name',
	"home_gym_district" = nullif(btrim("summary" -> 'homeGym' ->> 'district'), '')
WHERE "home_gym_id" IS NULL
	AND jsonb_typeof("summary" -> 'homeGym') = 'object'
	AND nullif("summary" -> 'homeGym' ->> 'id', '') IS NOT NULL;
