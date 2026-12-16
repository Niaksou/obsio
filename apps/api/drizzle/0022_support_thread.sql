CREATE TYPE "public"."support_side" AS ENUM('client', 'equipe');--> statement-breakpoint
CREATE TABLE "support_message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"side" "support_side" NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "support_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD COLUMN "last_message_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD COLUMN "last_message_side" "support_side" DEFAULT 'client' NOT NULL;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD COLUMN "author_read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD CONSTRAINT "support_ticket_id_organisation_id_unique" UNIQUE("id","organisation_id");--> statement-breakpoint
ALTER TABLE "support_message" ADD CONSTRAINT "support_message_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_message" ADD CONSTRAINT "support_message_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_message" ADD CONSTRAINT "support_message_ticket_id_organisation_id_support_ticket_id_organisation_id_fk" FOREIGN KEY ("ticket_id","organisation_id") REFERENCES "public"."support_ticket"("id","organisation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "support_message_ticket_id_created_at_index" ON "support_message" USING btree ("ticket_id","created_at");--> statement-breakpoint
CREATE POLICY "support_message_organisation_isolation" ON "support_message" AS PERMISSIVE FOR ALL TO public USING (organisation_id = app_current_organisation_id()) WITH CHECK (organisation_id = app_current_organisation_id());--> statement-breakpoint
-- Ajouté à la main : reprise des demandes existantes en fil de messages (la description, puis
-- la réponse de l'équipe), RLS levée le temps de la copie comme dans 0014.
ALTER TABLE "support_ticket" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "support_message" ("organisation_id", "ticket_id", "author_id", "side", "body", "created_at")
SELECT "organisation_id", "id", "author_id", 'client', "description", "created_at" FROM "support_ticket";--> statement-breakpoint
INSERT INTO "support_message" ("organisation_id", "ticket_id", "author_id", "side", "body", "created_at")
SELECT "organisation_id", "id", "replied_by", 'equipe', "reply", "replied_at" FROM "support_ticket"
WHERE "reply" IS NOT NULL AND "replied_by" IS NOT NULL AND "replied_at" IS NOT NULL;--> statement-breakpoint
UPDATE "support_ticket" SET
  "last_message_at" = coalesce("replied_at", "created_at"),
  "last_message_side" = CASE WHEN "reply" IS NOT NULL THEN 'equipe'::support_side ELSE 'client'::support_side END;--> statement-breakpoint
ALTER TABLE "support_ticket" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Un message n'est ni modifié ni supprimé par l'application.
ALTER TABLE "support_message" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE UPDATE, DELETE ON "support_message" FROM app_user;
