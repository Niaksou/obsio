ALTER TABLE "support_ticket" ADD COLUMN "awaiting_since" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "support_ticket" ADD COLUMN "first_response_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "support_ticket" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
-- Ajouté à la main : délais des demandes existantes, tirés de leur fil (RLS levée le temps de
-- la reprise, comme dans 0014).
ALTER TABLE "support_ticket" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_message" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "support_ticket" t SET
  "first_response_at" = (
    SELECT min(m."created_at") FROM "support_message" m WHERE m."ticket_id" = t."id" AND m."side" = 'equipe'
  ),
  "resolved_at" = CASE WHEN t."status" = 'resolue' THEN t."updated_at" END,
  "awaiting_since" = CASE WHEN t."status" = 'resolue' THEN NULL ELSE (
    SELECT min(m."created_at") FROM "support_message" m
    WHERE m."ticket_id" = t."id" AND m."side" = 'client' AND m."created_at" > coalesce(
      (SELECT max(e."created_at") FROM "support_message" e WHERE e."ticket_id" = t."id" AND e."side" = 'equipe'),
      '-infinity'
    )
  ) END;--> statement-breakpoint
ALTER TABLE "support_message" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "support_ticket" FORCE ROW LEVEL SECURITY;
