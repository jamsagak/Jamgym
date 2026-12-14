-- Faster and lighter Juntos rankings. Additive and idempotent: one generated column and one index
-- on tnt_membership_cache, one nullable column on users, nothing else changes.
-- home_gym_district_key is the district normalized for grouping (lower + trim). Postgres computes
-- it (and fills every existing row when the column is added), so no app code maintains it; the
-- sede ranking filters on it with an index and real planner statistics instead of lower(district).
-- users.ranking_checked_month is the last finished month whose monthly ranking wins were already
-- checked for that person, so Juntos checks each month once instead of on every load.
ALTER TABLE "tnt_membership_cache" ADD COLUMN IF NOT EXISTS "home_gym_district_key" text GENERATED ALWAYS AS (lower(btrim("home_gym_district"))) STORED;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ranking_checked_month" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tnt_membership_cache_district_key_idx" ON "tnt_membership_cache" USING btree ("home_gym_district_key");
