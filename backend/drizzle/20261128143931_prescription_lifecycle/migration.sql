CREATE SEQUENCE "public"."prescription_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
ALTER TABLE "prescription" ADD COLUMN "number" varchar(20);--> statement-breakpoint
ALTER TABLE "prescription" ADD COLUMN "validated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "prescription" ADD COLUMN "validated_by_user_id" text;--> statement-breakpoint
ALTER TABLE "prescription" ADD COLUMN "renewed_from_id" text;--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_number_key" UNIQUE("number");--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_validated_by_user_id_user_id_fkey" FOREIGN KEY ("validated_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_renewed_from_id_prescription_id_fkey" FOREIGN KEY ("renewed_from_id") REFERENCES "prescription"("id") ON DELETE RESTRICT;--> statement-breakpoint
-- Ordonnances existantes : elles ont été actives dès leur enregistrement, donc validées à leur création par leur auteur.
WITH ordered AS (SELECT "id", "created_at", row_number() OVER (ORDER BY "created_at", "id") AS n FROM "prescription")
UPDATE "prescription" p SET "number" = 'ORD-' || to_char(o."created_at", 'YYYY') || '-' || lpad(o.n::text, 6, '0'), "validated_at" = o."created_at", "validated_by_user_id" = p."created_by_user_id"
FROM ordered o WHERE p."id" = o."id";--> statement-breakpoint
SELECT setval('prescription_number_seq', GREATEST((SELECT count(*) FROM "prescription"), 1), (SELECT count(*) FROM "prescription") > 0);--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_validated_check" CHECK (("status" = 'DRAFT' AND "validated_at" IS NULL AND "number" IS NULL) OR ("status" <> 'DRAFT' AND ("status" = 'CANCELLED' OR ("validated_at" IS NOT NULL AND "number" IS NOT NULL))));