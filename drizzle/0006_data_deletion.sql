CREATE TABLE "postvera_data_deletion_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"subject_hash" text NOT NULL,
	"source_key" text NOT NULL,
	"confirmation_code_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"user_id" text,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_code" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"scheduled_for" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "postvera_social_connections" ADD COLUMN "provider_user_id_hash" text;--> statement-breakpoint
CREATE UNIQUE INDEX "deletion_request_subject_unique" ON "postvera_data_deletion_requests" USING btree ("kind","subject_hash","source_key");--> statement-breakpoint
CREATE UNIQUE INDEX "deletion_request_code_unique" ON "postvera_data_deletion_requests" USING btree ("confirmation_code_hash");--> statement-breakpoint
CREATE INDEX "deletion_request_status_idx" ON "postvera_data_deletion_requests" USING btree ("status","scheduled_for");--> statement-breakpoint
CREATE INDEX "deletion_request_user_idx" ON "postvera_data_deletion_requests" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "connection_provider_user_idx" ON "postvera_social_connections" USING btree ("provider_user_id_hash");