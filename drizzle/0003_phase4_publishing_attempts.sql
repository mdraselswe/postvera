CREATE TABLE "postvera_publication_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"publication_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"attempt_number" integer NOT NULL,
	"status" text NOT NULL,
	"provider_request_id" text,
	"error_code" text,
	"error_message" text,
	"retryable" boolean DEFAULT false NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "postvera_publication_attempts" ADD CONSTRAINT "postvera_publication_attempts_publication_id_postvera_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."postvera_publications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attempt_publication_number_unique" ON "postvera_publication_attempts" USING btree ("publication_id","attempt_number");--> statement-breakpoint
CREATE INDEX "attempt_workspace_idx" ON "postvera_publication_attempts" USING btree ("workspace_id");