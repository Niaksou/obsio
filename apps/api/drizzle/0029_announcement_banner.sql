CREATE TYPE "public"."banner_level" AS ENUM('information', 'maintenance');--> statement-breakpoint
CREATE TABLE "announcement_banner" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message" text NOT NULL,
	"level" "banner_level" NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"client_organisation_ids" uuid[],
	"author_id" uuid,
	"author_name" text NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "announcement_banner_dates" CHECK ("announcement_banner"."ends_at" > "announcement_banner"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "announcement_banner" ADD CONSTRAINT "announcement_banner_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "announcement_banner_ends_at_index" ON "announcement_banner" USING btree ("ends_at");--> statement-breakpoint
-- Ajouté à la main : un bandeau est retiré (withdrawn_at), jamais supprimé.
REVOKE DELETE ON "announcement_banner" FROM app_user;
