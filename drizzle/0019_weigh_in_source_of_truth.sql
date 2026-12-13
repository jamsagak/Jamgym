-- Data-only migration: the weigh-in history (body_weight_logs) becomes the single source of
-- truth for body weight. Additive and idempotent: it only inserts weigh-ins for people who
-- have none, and it only rewrites the profile copy of the weight.

-- 1. People with a profile weight and no weigh-in get one, dated when they finished onboarding
--    (else when their account was created). Dates use the gym's time zone (Lima).
INSERT INTO "body_weight_logs" ("user_id", "measured_on", "weight_kg", "source", "created_at")
SELECT
  p."user_id",
  (COALESCE(p."onboarding_completed_at", u."created_at", p."updated_at") AT TIME ZONE 'America/Lima')::date,
  p."bodyweight_kg",
  'manual',
  COALESCE(p."onboarding_completed_at", u."created_at", p."updated_at")
FROM "athlete_profile" AS p
JOIN "users" AS u ON u."id" = p."user_id"
WHERE p."bodyweight_kg" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "body_weight_logs" AS l WHERE l."user_id" = p."user_id");
--> statement-breakpoint

-- 2. The profile keeps a copy of the latest weigh-in (newest date, then newest entry), as the
--    app does after every weigh-in. This fixes profiles that drifted from the history.
UPDATE "athlete_profile" AS p
SET "bodyweight_kg" = latest."weight_kg"
FROM (
  SELECT DISTINCT ON ("user_id") "user_id", "weight_kg"
  FROM "body_weight_logs"
  ORDER BY "user_id", "measured_on" DESC, "created_at" DESC
) AS latest
WHERE latest."user_id" = p."user_id"
  AND p."bodyweight_kg" IS DISTINCT FROM latest."weight_kg";
