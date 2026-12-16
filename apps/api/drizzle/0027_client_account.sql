CREATE TYPE "public"."billing_period" AS ENUM('mensuel', 'annuel', 'unique');--> statement-breakpoint
CREATE TYPE "public"."contact_role" AS ENUM('decideur', 'facturation', 'technique', 'autre');--> statement-breakpoint
CREATE TYPE "public"."contract_plan" AS ENUM('essai', 'standard', 'sur_mesure');--> statement-breakpoint
CREATE TABLE "client_contact" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_organisation_id" uuid NOT NULL,
	"name" text NOT NULL,
	"role" "contact_role" NOT NULL,
	"job_title" text,
	"email" text,
	"phone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_contract" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_organisation_id" uuid NOT NULL,
	"client_name" text NOT NULL,
	"signed_on" date NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"plan" "contract_plan" NOT NULL,
	"price_cents" integer,
	"billing_period" "billing_period" NOT NULL,
	"tacit_renewal" boolean DEFAULT false NOT NULL,
	"note" text,
	"order_form_key" text,
	"order_form_name" text,
	"order_form_size" bigint,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_contract_order_form_key_unique" UNIQUE("order_form_key"),
	CONSTRAINT "client_contract_dates" CHECK ("client_contract"."ends_on" is null or "client_contract"."ends_on" >= "client_contract"."starts_on"),
	CONSTRAINT "client_contract_price" CHECK ("client_contract"."price_cents" is null or "client_contract"."price_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "client_note" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_organisation_id" uuid NOT NULL,
	"author_id" uuid,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "client_contract" ADD CONSTRAINT "client_contract_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_note" ADD CONSTRAINT "client_note_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_contact_client_organisation_id_index" ON "client_contact" USING btree ("client_organisation_id");--> statement-breakpoint
CREATE INDEX "client_contract_client_organisation_id_index" ON "client_contract" USING btree ("client_organisation_id");--> statement-breakpoint
CREATE INDEX "client_note_client_organisation_id_created_at_index" ON "client_note" USING btree ("client_organisation_id","created_at");--> statement-breakpoint
-- Ajouté à la main : contrats jamais supprimés, notes en ajout seul (registre de l'éditeur).
REVOKE DELETE ON "client_contract" FROM app_user;--> statement-breakpoint
REVOKE UPDATE, DELETE ON "client_note" FROM app_user;
