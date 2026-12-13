-- Routine history and deload sessions. Additive and idempotent: new nullable/defaulted columns
-- plus backfills that only fill values that are still empty.
-- routines.activated_at / deactivated_at: when a routine last became active and when another one
--   replaced it, so a routine activated mid-week starts that day and the streak survives a switch.
-- workouts.deload: logged in a planned deload week, so progression skips it after a switch too.
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "activated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "deactivated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "deload" boolean DEFAULT false NOT NULL;--> statement-breakpoint

-- A trainer's routine became active when the person accepted it.
UPDATE "routines"
SET "activated_at" = "responded_at"
WHERE "activated_at" IS NULL
  AND "source" = 'trainer'
  AND "status" = 'accepted'
  AND "responded_at" IS NOT NULL;
--> statement-breakpoint

-- Sessions already logged in a deload week of each person's active routine keep that mark when
-- they switch routines later (mirrors mesocycleAnchor and isDeloadDate; dates in Lima time).
UPDATE "workouts" AS w
SET "deload" = true
FROM (
  SELECT
    r."user_id",
    CASE
      WHEN r."cycle_start_date" IS NOT NULL THEN date_trunc('week', r."cycle_start_date")::date
      ELSE date_trunc('week', s.started)::date + (CASE WHEN extract(isodow FROM s.started) >= 5 THEN 7 ELSE 0 END)
    END AS anchor
  FROM "routines" AS r
  CROSS JOIN LATERAL (
    SELECT (COALESCE(r."activated_at", r."created_at") AT TIME ZONE 'America/Lima')::date AS started
  ) AS s
  WHERE r."active"
) AS a
WHERE w."user_id" = a."user_id"
  AND NOT w."deload"
  AND w."performed_on" >= a.anchor
  AND ((w."performed_on" - a.anchor) / 7) % 4 = 3;
