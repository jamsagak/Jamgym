CREATE TABLE "coach_usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"model" text NOT NULL,
	"tier" text NOT NULL,
	"route_reason" text NOT NULL,
	"escalated" boolean DEFAULT false NOT NULL,
	"outcome" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cache_read_input_tokens" integer DEFAULT 0 NOT NULL,
	"cache_creation_input_tokens" integer DEFAULT 0 NOT NULL,
	"iterations" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" numeric(12, 6) DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "coach_usage_events" ADD CONSTRAINT "coach_usage_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coach_usage_events_user_created_idx" ON "coach_usage_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "coach_usage_events_created_idx" ON "coach_usage_events" USING btree ("created_at");