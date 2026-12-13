-- Admin support log and expiring trainer routine queue. Additive and idempotent.
-- admin_audit_log: append-only record of admin support actions (today: ending a member's TNT link).
-- pending_trainer_routines.expired_at: a routine queued for an unlinked member that waited too long
--   (or whose trainer lost the role) is marked expired and never delivered; the row is kept.
CREATE TABLE IF NOT EXISTS "admin_audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"target_user_id" uuid,
	"action" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pending_trainer_routines" ADD COLUMN IF NOT EXISTS "expired_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "admin_audit_log_target_idx" ON "admin_audit_log" USING btree ("target_user_id","at");--> statement-breakpoint

-- admin_audit_log is append-only: rows can be inserted, never changed, deleted or truncated.
CREATE OR REPLACE FUNCTION "admin_audit_log_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_log is append-only';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "admin_audit_log_no_update_delete" ON "admin_audit_log";--> statement-breakpoint
CREATE TRIGGER "admin_audit_log_no_update_delete" BEFORE UPDATE OR DELETE ON "admin_audit_log" FOR EACH ROW EXECUTE FUNCTION "admin_audit_log_append_only"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "admin_audit_log_no_truncate" ON "admin_audit_log";--> statement-breakpoint
CREATE TRIGGER "admin_audit_log_no_truncate" BEFORE TRUNCATE ON "admin_audit_log" FOR EACH STATEMENT EXECUTE FUNCTION "admin_audit_log_append_only"();--> statement-breakpoint

-- Routines that already waited longer than 30 days for their member to link expire now.
UPDATE "pending_trainer_routines"
SET "expired_at" = now()
WHERE "delivered_at" IS NULL
  AND "expired_at" IS NULL
  AND "created_at" < now() - interval '30 days';
