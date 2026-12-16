ALTER TABLE "support_ticket" DROP CONSTRAINT "support_ticket_replied_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "support_ticket" DROP COLUMN "description";--> statement-breakpoint
ALTER TABLE "support_ticket" DROP COLUMN "reply";--> statement-breakpoint
ALTER TABLE "support_ticket" DROP COLUMN "replied_at";--> statement-breakpoint
ALTER TABLE "support_ticket" DROP COLUMN "replied_by";