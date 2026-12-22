ALTER TABLE "postvera_invitations" ADD COLUMN "invited_by" text;--> statement-breakpoint
ALTER TABLE "postvera_invitations" ADD COLUMN "delivery_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "postvera_invitations" ADD COLUMN "delivery_provider" text;--> statement-breakpoint
ALTER TABLE "postvera_invitations" ADD COLUMN "delivery_error_code" text;--> statement-breakpoint
ALTER TABLE "postvera_invitations" ADD COLUMN "last_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "postvera_invitations" ADD COLUMN "accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "postvera_invitations" ADD COLUMN "accepted_by_user_id" text;--> statement-breakpoint
ALTER TABLE "postvera_invitations" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "postvera_invitation_token_hash_unique" ON "postvera_invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "postvera_invitation_org_status_idx" ON "postvera_invitations" USING btree ("organization_id","status");