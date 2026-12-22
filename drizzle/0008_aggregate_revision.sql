CREATE TABLE "postvera_aggregate_revisions" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"revision" bigint DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "postvera_aggregate_revisions" ADD CONSTRAINT "postvera_aggregate_revisions_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Backfill: every already-onboarded organization starts at revision 1.
INSERT INTO "postvera_aggregate_revisions" ("organization_id", "revision")
SELECT "id", 1 FROM "postvera_organizations"
ON CONFLICT ("organization_id") DO NOTHING;
