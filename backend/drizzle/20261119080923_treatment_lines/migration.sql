CREATE TYPE "line_change_reason" AS ENUM('INITIAL', 'TREATMENT_FAILURE', 'ADVERSE_EFFECTS', 'INTERACTIONS', 'STOCK_OUT', 'SIMPLIFICATION', 'OTHER');--> statement-breakpoint
CREATE TABLE "treatment_line_change" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"prescription_id" text NOT NULL,
	"from_line" integer,
	"to_line" integer NOT NULL,
	"reason" "line_change_reason" NOT NULL,
	"note" text,
	"decided_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prescription" ADD COLUMN "treatment_line" integer;--> statement-breakpoint
ALTER TABLE "therapeutic_class" ADD COLUMN "code" varchar(30);--> statement-breakpoint
ALTER TABLE "therapeutic_class" ADD CONSTRAINT "therapeutic_class_code_key" UNIQUE("code");--> statement-breakpoint
CREATE INDEX "treatment_line_change_patient_idx" ON "treatment_line_change" ("patient_id","created_at");--> statement-breakpoint
CREATE INDEX "treatment_line_change_etablissement_idx" ON "treatment_line_change" ("etablissement_id","created_at");--> statement-breakpoint
ALTER TABLE "treatment_line_change" ADD CONSTRAINT "treatment_line_change_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "treatment_line_change" ADD CONSTRAINT "treatment_line_change_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "treatment_line_change" ADD CONSTRAINT "treatment_line_change_prescription_id_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescription"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "treatment_line_change" ADD CONSTRAINT "treatment_line_change_decided_by_user_id_user_id_fkey" FOREIGN KEY ("decided_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_treatment_line_check" CHECK ("treatment_line" IS NULL OR "treatment_line" BETWEEN 1 AND 3);--> statement-breakpoint
-- Classes de référence utilisées par les règles (lignes ARV, interactions par catégorie). Les médicaments y sont rattachés depuis la bibliothèque.
INSERT INTO "therapeutic_class" ("id", "code", "name", "description") VALUES
  (gen_random_uuid()::text, 'ARV', 'Antirétroviraux (ARV)', 'Traitement de l''infection à VIH. Une ordonnance qui en contient doit préciser sa ligne thérapeutique.'),
  (gen_random_uuid()::text, 'ANTITUBERCULOSIS', 'Antituberculeux', 'Traitement de la tuberculose (infection opportuniste).'),
  (gen_random_uuid()::text, 'ANTIMALARIAL', 'Antipaludiques', 'Traitement et prévention du paludisme.'),
  (gen_random_uuid()::text, 'ANTIFUNGAL', 'Antifongiques', 'Traitement des infections fongiques (infections opportunistes).'),
  (gen_random_uuid()::text, 'ANTIBIOTIC', 'Antibiotiques', 'Traitement et prophylaxie des infections bactériennes (dont cotrimoxazole).')
ON CONFLICT ("name") DO UPDATE SET "code" = EXCLUDED."code";
