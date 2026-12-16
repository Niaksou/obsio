CREATE TYPE "public"."support_kind" AS ENUM('bug', 'question', 'suggestion');--> statement-breakpoint
CREATE TYPE "public"."support_status" AS ENUM('nouvelle', 'en_cours', 'resolue');--> statement-breakpoint
CREATE TABLE "support_ticket" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"kind" "support_kind" NOT NULL,
	"subject" text NOT NULL,
	"description" text NOT NULL,
	"context" jsonb NOT NULL,
	"status" "support_status" DEFAULT 'nouvelle' NOT NULL,
	"reply" text,
	"replied_at" timestamp with time zone,
	"replied_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "support_ticket" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD CONSTRAINT "support_ticket_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD CONSTRAINT "support_ticket_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD CONSTRAINT "support_ticket_replied_by_users_id_fk" FOREIGN KEY ("replied_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "support_ticket_organisation_id_created_at_index" ON "support_ticket" USING btree ("organisation_id","created_at");--> statement-breakpoint
CREATE INDEX "support_ticket_author_id_index" ON "support_ticket" USING btree ("author_id");--> statement-breakpoint
CREATE POLICY "support_ticket_organisation_isolation" ON "support_ticket" AS PERMISSIVE FOR ALL TO public USING (organisation_id = app_current_organisation_id()) WITH CHECK (organisation_id = app_current_organisation_id());--> statement-breakpoint
-- Ajouté à la main : la RLS s'applique aussi au propriétaire, et une demande de support n'est
-- jamais supprimée par l'application (seul pnpm org:delete, par app_owner, la supprime).
ALTER TABLE "support_ticket" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE DELETE ON "support_ticket" FROM app_user;
