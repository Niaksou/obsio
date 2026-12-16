CREATE TYPE "public"."support_priority" AS ENUM('basse', 'normale', 'urgente');--> statement-breakpoint
ALTER TABLE "support_ticket" ADD COLUMN "priority" "support_priority" DEFAULT 'normale' NOT NULL;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD CONSTRAINT "support_ticket_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;