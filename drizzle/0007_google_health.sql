CREATE TYPE "public"."activity_source" AS ENUM('app', 'google_health');--> statement-breakpoint
CREATE TYPE "public"."health_connection_status" AS ENUM('connected', 'reconnect');--> statement-breakpoint
CREATE TYPE "public"."measurement_source" AS ENUM('manual', 'google_health');--> statement-breakpoint
CREATE TABLE "body_weight_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"measured_on" date NOT NULL,
	"weight_kg" numeric(5, 2) NOT NULL,
	"source" "measurement_source" DEFAULT 'manual' NOT NULL,
	"external_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"steps" integer,
	"resting_hr" integer,
	"sleep_minutes" integer,
	"active_minutes" integer,
	"source" "measurement_source" DEFAULT 'google_health' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "health_connections" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"status" "health_connection_status" DEFAULT 'connected' NOT NULL,
	"last_sync_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"cursors" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cardio_logs" ADD COLUMN "avg_heart_rate" integer;--> statement-breakpoint
ALTER TABLE "cardio_logs" ADD COLUMN "source" "activity_source" DEFAULT 'app' NOT NULL;--> statement-breakpoint
ALTER TABLE "cardio_logs" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "source" "activity_source" DEFAULT 'app' NOT NULL;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "body_weight_logs" ADD CONSTRAINT "body_weight_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_metrics" ADD CONSTRAINT "daily_metrics_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health_connections" ADD CONSTRAINT "health_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "body_weight_logs_user_date_idx" ON "body_weight_logs" USING btree ("user_id","measured_on");--> statement-breakpoint
CREATE UNIQUE INDEX "body_weight_logs_user_source_external_idx" ON "body_weight_logs" USING btree ("user_id","source","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_metrics_user_date_idx" ON "daily_metrics" USING btree ("user_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "cardio_logs_workout_external_idx" ON "cardio_logs" USING btree ("workout_id","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workouts_user_source_external_idx" ON "workouts" USING btree ("user_id","source","external_id");