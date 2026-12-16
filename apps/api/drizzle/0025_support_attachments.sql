CREATE TABLE "support_attachment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organisation_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_attachment_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
ALTER TABLE "support_attachment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_message" ADD CONSTRAINT "support_message_id_organisation_id_unique" UNIQUE("id","organisation_id");--> statement-breakpoint
ALTER TABLE "support_attachment" ADD CONSTRAINT "support_attachment_organisation_id_organisation_id_fk" FOREIGN KEY ("organisation_id") REFERENCES "public"."organisation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_attachment" ADD CONSTRAINT "support_attachment_message_id_organisation_id_support_message_id_organisation_id_fk" FOREIGN KEY ("message_id","organisation_id") REFERENCES "public"."support_message"("id","organisation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "support_attachment_message_id_index" ON "support_attachment" USING btree ("message_id");--> statement-breakpoint
CREATE POLICY "support_attachment_organisation_isolation" ON "support_attachment" AS PERMISSIVE FOR ALL TO public USING (organisation_id = app_current_organisation_id()) WITH CHECK (organisation_id = app_current_organisation_id());--> statement-breakpoint
-- Ajouté à la main : RLS aussi pour le propriétaire ; une pièce jointe n'est ni modifiée ni
-- supprimée par l'application.
ALTER TABLE "support_attachment" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE UPDATE, DELETE ON "support_attachment" FROM app_user;
