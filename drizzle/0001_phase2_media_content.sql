CREATE TABLE "postvera_content_variant_media" (
	"variant_id" text NOT NULL,
	"media_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_content_variants" (
	"id" text PRIMARY KEY NOT NULL,
	"content_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"platform" text NOT NULL,
	"social_connection_id" text,
	"caption" text DEFAULT '' NOT NULL,
	"hashtags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"first_comment" text DEFAULT '' NOT NULL,
	"cover_media_id" text,
	"scheduled_at_utc" timestamp with time zone,
	"timezone" text DEFAULT 'Asia/Dhaka' NOT NULL,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_contents" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"title" text NOT NULL,
	"internal_note" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"approval_mode" text DEFAULT 'direct' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"approved_version" integer,
	"package_period_id" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_media_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"uploader_id" text NOT NULL,
	"source" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"storage_key" text NOT NULL,
	"checksum" text,
	"width" integer,
	"height" integer,
	"duration_seconds" integer,
	"status" text DEFAULT 'uploading' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"linked_from_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_media_variants" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"media_id" text NOT NULL,
	"kind" text NOT NULL,
	"storage_key" text NOT NULL,
	"width" integer,
	"height" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_package_periods" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"label" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"quota_total" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_quota_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"package_period_id" text NOT NULL,
	"content_id" text NOT NULL,
	"type" text NOT NULL,
	"amount" integer DEFAULT 1 NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "postvera_content_variant_media" ADD CONSTRAINT "postvera_content_variant_media_variant_id_postvera_content_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."postvera_content_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postvera_content_variant_media" ADD CONSTRAINT "postvera_content_variant_media_media_id_postvera_media_assets_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."postvera_media_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postvera_content_variants" ADD CONSTRAINT "postvera_content_variants_content_id_postvera_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."postvera_contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postvera_contents" ADD CONSTRAINT "postvera_contents_workspace_id_postvera_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."postvera_workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postvera_media_assets" ADD CONSTRAINT "postvera_media_assets_workspace_id_postvera_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."postvera_workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postvera_media_variants" ADD CONSTRAINT "postvera_media_variants_media_id_postvera_media_assets_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."postvera_media_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postvera_package_periods" ADD CONSTRAINT "postvera_package_periods_workspace_id_postvera_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."postvera_workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "variant_media_unique" ON "postvera_content_variant_media" USING btree ("variant_id","media_id");--> statement-breakpoint
CREATE UNIQUE INDEX "variant_content_platform_unique" ON "postvera_content_variants" USING btree ("content_id","platform");--> statement-breakpoint
CREATE INDEX "variant_workspace_idx" ON "postvera_content_variants" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "content_workspace_status_idx" ON "postvera_contents" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "media_workspace_status_idx" ON "postvera_media_assets" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "media_storage_key_unique" ON "postvera_media_assets" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "media_variant_media_idx" ON "postvera_media_variants" USING btree ("media_id");--> statement-breakpoint
CREATE INDEX "package_workspace_idx" ON "postvera_package_periods" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "quota_period_idx" ON "postvera_quota_ledger" USING btree ("package_period_id");--> statement-breakpoint
CREATE INDEX "quota_content_idx" ON "postvera_quota_ledger" USING btree ("content_id");