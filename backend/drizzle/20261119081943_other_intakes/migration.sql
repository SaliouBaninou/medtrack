CREATE TYPE "intake_category" AS ENUM('PLANT', 'SELF_MEDICATION', 'SUPPLEMENT', 'ALCOHOL', 'OTHER');--> statement-breakpoint
CREATE TYPE "intake_frequency" AS ENUM('DAILY', 'WEEKLY', 'OCCASIONAL');--> statement-breakpoint
CREATE TYPE "substance_kind" AS ENUM('DRUG', 'PLANT', 'SUPPLEMENT', 'ALCOHOL', 'FOOD');--> statement-breakpoint
ALTER TYPE "alert_type" ADD VALUE 'INTERACTION';--> statement-breakpoint
CREATE TABLE "patient_other_intake" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"category" "intake_category" NOT NULL,
	"name" varchar(255) NOT NULL,
	"ingredient_id" text,
	"medication_id" text,
	"frequency" "intake_frequency" NOT NULL,
	"details" text,
	"started_on" date,
	"stopped_on" date,
	"declared_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "active_ingredient" ADD COLUMN "kind" "substance_kind" DEFAULT 'DRUG'::"substance_kind" NOT NULL;--> statement-breakpoint
CREATE INDEX "patient_other_intake_patient_idx" ON "patient_other_intake" ("patient_id","created_at");--> statement-breakpoint
ALTER TABLE "patient_other_intake" ADD CONSTRAINT "patient_other_intake_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_other_intake" ADD CONSTRAINT "patient_other_intake_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_other_intake" ADD CONSTRAINT "patient_other_intake_ingredient_id_active_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "active_ingredient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_other_intake" ADD CONSTRAINT "patient_other_intake_medication_id_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medication"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_other_intake" ADD CONSTRAINT "patient_other_intake_declared_by_user_id_user_id_fkey" FOREIGN KEY ("declared_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
-- Catalogue de départ de ce que les patients déclarent prendre en plus : des noms seulement, aucune interaction.
-- Les interactions se saisissent dans la bibliothèque avec leur source. Une substance déjà présente n'est pas modifiée.
INSERT INTO "active_ingredient" ("id", "normalized_name", "synonyms", "kind", "description") VALUES
  (gen_random_uuid()::text, 'alcool (ethanol)', ARRAY['alcool','éthanol','bière','vin','vin de palme','malamba','whisky','liqueur'], 'ALCOHOL', 'Boissons alcoolisées.'),
  (gen_random_uuid()::text, 'millepertuis', ARRAY['Hypericum perforatum','herbe de la Saint-Jean'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'artemisia', ARRAY['Artemisia annua','Artemisia afra','armoise','tisane d''artemisia'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'kinkeliba', ARRAY['Combretum micranthum','kinkéliba'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'iboga', ARRAY['Tabernanthe iboga','bois sacré'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'moringa', ARRAY['Moringa oleifera'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'ail', ARRAY['Allium sativum','gousse d''ail'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'gingembre', ARRAY['Zingiber officinale'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'neem', ARRAY['Azadirachta indica','margousier'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'aloe vera', ARRAY['aloès'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'kola', ARRAY['noix de kola','Cola nitida','Cola acuminata'], 'PLANT', NULL),
  (gen_random_uuid()::text, 'pamplemousse', ARRAY['jus de pamplemousse','Citrus paradisi'], 'FOOD', NULL),
  (gen_random_uuid()::text, 'fer', ARRAY['sulfate ferreux','fumarate ferreux','supplément de fer'], 'SUPPLEMENT', NULL),
  (gen_random_uuid()::text, 'calcium', ARRAY['carbonate de calcium'], 'SUPPLEMENT', NULL),
  (gen_random_uuid()::text, 'magnesium', ARRAY['magnésium'], 'SUPPLEMENT', NULL),
  (gen_random_uuid()::text, 'zinc', ARRAY[]::text[], 'SUPPLEMENT', NULL),
  (gen_random_uuid()::text, 'multivitamines', ARRAY['vitamines','complexe vitaminique'], 'SUPPLEMENT', NULL)
ON CONFLICT ("normalized_name") DO NOTHING;
