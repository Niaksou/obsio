CREATE TYPE "public"."invoice_status" AS ENUM('a_envoyer', 'envoyee', 'payee', 'annulee');--> statement-breakpoint
CREATE TABLE "client_invoice" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_organisation_id" uuid NOT NULL,
	"client_name" text NOT NULL,
	"label" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"planned_on" date NOT NULL,
	"status" "invoice_status" DEFAULT 'a_envoyer' NOT NULL,
	"number" text,
	"sent_on" date,
	"due_on" date,
	"paid_on" date,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_invoice_amount" CHECK ("client_invoice"."amount_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "client_invoice" ADD CONSTRAINT "client_invoice_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_invoice_client_organisation_id_index" ON "client_invoice" USING btree ("client_organisation_id");--> statement-breakpoint
CREATE INDEX "client_invoice_status_index" ON "client_invoice" USING btree ("status");--> statement-breakpoint
-- Ajouté à la main : une facture est annulée, jamais supprimée (pièce comptable).
REVOKE DELETE ON "client_invoice" FROM app_user;
