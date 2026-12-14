-- Custom notifications from the admins (promotions, events, notices). Additive and idempotent:
-- one new table and one new partial unique index, nothing else changes. push_campaigns keeps each
-- campaign (text, in-app link, audience, when it goes out, its status and counts); the scheduler
-- sends the scheduled ones. The in-app copy is a notifications row of the new text type
-- 'announcement' (notifications.type is plain text: no enum to alter) pointing at the campaign;
-- the partial unique index keeps one per person and campaign, so a resumed delivery never
-- repeats it. No backfill: there are no campaigns or announcements yet.
CREATE TABLE IF NOT EXISTS "push_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" uuid,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"url" text DEFAULT '/' NOT NULL,
	"audience" jsonb NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"canceled_at" timestamp with time zone,
	"recipient_count" integer DEFAULT 0 NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_campaigns_status" CHECK ("push_campaigns"."status" in ('scheduled', 'sending', 'sent', 'canceled', 'expired'))
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "push_campaigns" ADD CONSTRAINT "push_campaigns_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "push_campaigns_status_idx" ON "push_campaigns" USING btree ("status","scheduled_for");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "push_campaigns_scheduled_idx" ON "push_campaigns" USING btree ("scheduled_for");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_announcement_idx" ON "notifications" USING btree ("user_id","entity_id") WHERE "notifications"."type" = 'announcement';
