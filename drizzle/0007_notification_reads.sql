CREATE TABLE "postvera_notification_reads" (
	"notification_id" text NOT NULL,
	"user_id" text NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "postvera_notification_reads_notification_id_user_id_pk" PRIMARY KEY("notification_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "postvera_notifications" ADD COLUMN "organization_id" text;--> statement-breakpoint
ALTER TABLE "postvera_notification_reads" ADD CONSTRAINT "postvera_notification_reads_notification_id_postvera_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."postvera_notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_read_user_idx" ON "postvera_notification_reads" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notification_workspace_idx" ON "postvera_notifications" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "notification_org_idx" ON "postvera_notifications" USING btree ("organization_id","created_at");