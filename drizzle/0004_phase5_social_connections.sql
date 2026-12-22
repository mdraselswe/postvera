CREATE TABLE "postvera_connection_events" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"connection_id" text,
	"platform" text NOT NULL,
	"event" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_oauth_states" (
	"id" text PRIMARY KEY NOT NULL,
	"state_hash" text NOT NULL,
	"organization_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"platform" text NOT NULL,
	"redirect_to" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "postvera_oauth_states_state_hash_unique" UNIQUE("state_hash")
);
--> statement-breakpoint
CREATE TABLE "postvera_social_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"platform" text NOT NULL,
	"external_account_id" text NOT NULL,
	"display_name" text NOT NULL,
	"username" text,
	"avatar_url" text,
	"status" text DEFAULT 'connected' NOT NULL,
	"scopes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"token_expires_at" timestamp with time zone,
	"last_health_check_at" timestamp with time zone,
	"mode" text DEFAULT 'fake' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postvera_social_credentials" (
	"connection_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"encrypted_access_token" text NOT NULL,
	"encrypted_refresh_token" text,
	"encryption_key_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "postvera_social_connections" ADD CONSTRAINT "postvera_social_connections_workspace_id_postvera_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."postvera_workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postvera_social_credentials" ADD CONSTRAINT "postvera_social_credentials_connection_id_postvera_social_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."postvera_social_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connection_event_workspace_idx" ON "postvera_connection_events" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "oauth_state_expiry_idx" ON "postvera_oauth_states" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "connection_workspace_platform_account_unique" ON "postvera_social_connections" USING btree ("workspace_id","platform","external_account_id");--> statement-breakpoint
CREATE INDEX "connection_workspace_idx" ON "postvera_social_connections" USING btree ("workspace_id");