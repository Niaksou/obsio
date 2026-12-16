CREATE TYPE "public"."mailing_category" AS ENUM('information', 'maintenance', 'sous_traitant');--> statement-breakpoint
CREATE TYPE "public"."recipient_status" AS ENUM('en_attente', 'envoye', 'echec');--> statement-breakpoint
CREATE TABLE "client_mailing" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "mailing_category" NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"all_clients" boolean NOT NULL,
	"sent_by" uuid,
	"sender_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_mailing_recipient" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mailing_id" uuid NOT NULL,
	"client_organisation_id" uuid NOT NULL,
	"client_name" text NOT NULL,
	"email" text NOT NULL,
	"status" "recipient_status" DEFAULT 'en_attente' NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "client_mailing" ADD CONSTRAINT "client_mailing_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_mailing_recipient" ADD CONSTRAINT "client_mailing_recipient_mailing_id_client_mailing_id_fk" FOREIGN KEY ("mailing_id") REFERENCES "public"."client_mailing"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_mailing_created_at_index" ON "client_mailing" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "client_mailing_recipient_mailing_id_index" ON "client_mailing_recipient" USING btree ("mailing_id");--> statement-breakpoint
CREATE INDEX "client_mailing_recipient_client_organisation_id_index" ON "client_mailing_recipient" USING btree ("client_organisation_id");--> statement-breakpoint
-- Ajouté à la main : preuve des envois, jamais supprimée ; seul l'état d'un destinataire change.
REVOKE UPDATE, DELETE ON "client_mailing" FROM app_user;--> statement-breakpoint
REVOKE DELETE ON "client_mailing_recipient" FROM app_user;
