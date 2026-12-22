CREATE TABLE "postvera_comments" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"content_id" text NOT NULL,
	"author_id" text NOT NULL,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"kind" text DEFAULT 'comment' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_content_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"content_id" text NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text,
	"user_id" text,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_outbox_events" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "postvera_posting_slots" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"weekday" integer NOT NULL,
	"local_time" text NOT NULL,
	"platforms" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"label" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_publications" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"content_id" text NOT NULL,
	"variant_id" text NOT NULL,
	"platform" text NOT NULL,
	"social_connection_id" text,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"scheduled_at_utc" timestamp with time zone NOT NULL,
	"timezone" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"external_post_id" text,
	"external_url" text,
	"last_error_code" text,
	"last_error_message" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_retry_at_utc" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "postvera_comments" ADD CONSTRAINT "postvera_comments_content_id_postvera_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."postvera_contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postvera_publications" ADD CONSTRAINT "postvera_publications_content_id_postvera_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."postvera_contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postvera_publications" ADD CONSTRAINT "postvera_publications_variant_id_postvera_content_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."postvera_content_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comment_content_idx" ON "postvera_comments" USING btree ("content_id");--> statement-breakpoint
CREATE UNIQUE INDEX "content_version_unique" ON "postvera_content_versions" USING btree ("content_id","version");--> statement-breakpoint
CREATE INDEX "notification_user_idx" ON "postvera_notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "outbox_status_idx" ON "postvera_outbox_events" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "posting_slot_workspace_idx" ON "postvera_posting_slots" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "publication_idempotency_unique" ON "postvera_publications" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "publication_due_idx" ON "postvera_publications" USING btree ("status","scheduled_at_utc");--> statement-breakpoint
CREATE INDEX "publication_workspace_idx" ON "postvera_publications" USING btree ("workspace_id");