-- Routine activation history. Additive and idempotent: a new table, nothing else changes.
-- routines.activated_at / deactivated_at hold only a routine's latest active period; activating a
-- saved routine again overwrote its earlier period, so the streak lost those dates. From now on that
-- earlier period is copied into routine_periods first. No backfill is needed: the current columns
-- stay the source of each routine's latest period (they are read together with this table), and
-- periods already overwritten before this migration are not recoverable.
CREATE TABLE IF NOT EXISTS "routine_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"routine_id" uuid NOT NULL,
	"days" jsonb NOT NULL,
	"activated_at" timestamp with time zone NOT NULL,
	"deactivated_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "routine_periods" ADD CONSTRAINT "routine_periods_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "routine_periods" ADD CONSTRAINT "routine_periods_routine_id_routines_id_fk" FOREIGN KEY ("routine_id") REFERENCES "public"."routines"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "routine_periods_user_idx" ON "routine_periods" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "routine_periods_routine_idx" ON "routine_periods" USING btree ("routine_id");
