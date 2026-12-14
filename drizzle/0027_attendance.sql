-- Weekly gym attendance from TNT door check-ins. Additive and idempotent: two new tables and two
-- nullable columns, nothing else changes. gym_visits keeps ONLY the calendar date of each visit
-- (never the time, the door, the QR payload or the member code). attendance_goals keeps the
-- weekly goal history: a week uses the latest row effective on or before it. No backfill: the
-- first sync imports the visits from TNT and the first computation inserts the default goal.
CREATE TABLE IF NOT EXISTS "attendance_goals" (
	"user_id" uuid NOT NULL,
	"weekly_goal" smallint NOT NULL,
	"effective_week" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_goals_user_id_effective_week_pk" PRIMARY KEY("user_id","effective_week"),
	CONSTRAINT "attendance_goals_weekly_goal" CHECK ("attendance_goals"."weekly_goal" between 1 and 7),
	CONSTRAINT "attendance_goals_monday" CHECK (extract(isodow from "attendance_goals"."effective_week") = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "gym_visits" (
	"user_id" uuid NOT NULL,
	"visit_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gym_visits_user_id_visit_date_pk" PRIMARY KEY("user_id","visit_date")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "visits_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "visits_synced_through" date;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "attendance_goals" ADD CONSTRAINT "attendance_goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "gym_visits" ADD CONSTRAINT "gym_visits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
