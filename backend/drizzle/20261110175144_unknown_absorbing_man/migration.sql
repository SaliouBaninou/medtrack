CREATE TABLE "active_ingredient" (
	"id" text PRIMARY KEY,
	"normalized_name" varchar(255) NOT NULL UNIQUE,
	"synonyms" text[] DEFAULT '{}'::text[] NOT NULL,
	"external_id" text,
	"description" text,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "adverse_effect" (
	"id" text PRIMARY KEY,
	"ingredient_id" text,
	"medication_id" text,
	"name" varchar(255) NOT NULL,
	"description" text,
	"frequency" varchar(40),
	"severity" varchar(50),
	"population" text,
	"precaution" text,
	"source_id" text NOT NULL,
	"last_verified_at" timestamp,
	"status" varchar(30) DEFAULT 'PENDING_REVIEW' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contraindication" (
	"id" text PRIMARY KEY,
	"medication_id" text,
	"ingredient_id" text,
	"category" varchar(100) NOT NULL,
	"description" text NOT NULL,
	"conditions" text,
	"source_id" text NOT NULL,
	"status" varchar(30) DEFAULT 'PENDING_REVIEW' NOT NULL,
	"last_verified_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "drug_information_evidence" (
	"id" text PRIMARY KEY,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" text NOT NULL,
	"source_id" text NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "drug_information_review" (
	"id" text PRIMARY KEY,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" text NOT NULL,
	"previous_status" varchar(30),
	"new_status" varchar(30) NOT NULL,
	"reviewer_user_id" text NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "drug_information_source" (
	"id" text PRIMARY KEY,
	"name" varchar(255) NOT NULL,
	"publisher" varchar(255),
	"document_type" varchar(100),
	"reference" text,
	"external_id" text,
	"published_at" date,
	"accessed_at" timestamp,
	"updated_at" timestamp,
	"version" varchar(100),
	"license" text,
	"status" varchar(30) DEFAULT 'PENDING_REVIEW' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "drug_interaction" (
	"id" text PRIMARY KEY,
	"ingredient_a_id" text NOT NULL,
	"ingredient_b_id" text NOT NULL,
	"interaction_type" varchar(50) NOT NULL,
	"severity" varchar(40) NOT NULL,
	"description" text NOT NULL,
	"mechanism" text,
	"clinical_consequence" text,
	"recommendation" text,
	"conditions" text,
	"source_id" text NOT NULL,
	"source_published_at" date,
	"last_verified_at" timestamp,
	"status" varchar(30) DEFAULT 'PENDING_REVIEW' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "medication" (
	"id" text PRIMARY KEY,
	"brand_name" varchar(255) NOT NULL,
	"inn" varchar(255),
	"external_code" varchar(150),
	"manufacturer" varchar(255),
	"country" varchar(100),
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"dosage" varchar(255),
	"form" varchar(100),
	"route" varchar(100),
	"concentration" varchar(100),
	"packaging" text,
	"excipients" text,
	"indications" text,
	"information" text,
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "medication_class" (
	"medication_id" text NOT NULL,
	"class_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "medication_ingredient" (
	"medication_id" text NOT NULL,
	"ingredient_id" text NOT NULL,
	"quantity" varchar(100),
	"unit" varchar(50)
);
--> statement-breakpoint
CREATE TABLE "precaution" (
	"id" text PRIMARY KEY,
	"medication_id" text,
	"ingredient_id" text,
	"category" varchar(100) NOT NULL,
	"description" text NOT NULL,
	"conditions" text,
	"source_id" text NOT NULL,
	"status" varchar(30) DEFAULT 'PENDING_REVIEW' NOT NULL,
	"last_verified_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "therapeutic_class" (
	"id" text PRIMARY KEY,
	"name" varchar(255) NOT NULL UNIQUE,
	"description" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "active_ingredient_name_idx" ON "active_ingredient" ("normalized_name");--> statement-breakpoint
CREATE INDEX "drug_information_evidence_entity_idx" ON "drug_information_evidence" ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "drug_information_review_entity_idx" ON "drug_information_review" ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "drug_interaction_pair_unique" ON "drug_interaction" ("ingredient_a_id","ingredient_b_id");--> statement-breakpoint
CREATE INDEX "drug_interaction_severity_idx" ON "drug_interaction" ("severity");--> statement-breakpoint
CREATE INDEX "drug_interaction_status_idx" ON "drug_interaction" ("status");--> statement-breakpoint
CREATE INDEX "medication_brand_name_idx" ON "medication" ("brand_name");--> statement-breakpoint
CREATE INDEX "medication_inn_idx" ON "medication" ("inn");--> statement-breakpoint
CREATE INDEX "medication_status_idx" ON "medication" ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "medication_class_pk" ON "medication_class" ("medication_id","class_id");--> statement-breakpoint
CREATE UNIQUE INDEX "medication_ingredient_pk" ON "medication_ingredient" ("medication_id","ingredient_id");--> statement-breakpoint
CREATE INDEX "medication_ingredient_ingredient_idx" ON "medication_ingredient" ("ingredient_id");--> statement-breakpoint
ALTER TABLE "adverse_effect" ADD CONSTRAINT "adverse_effect_ingredient_id_active_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "active_ingredient"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "adverse_effect" ADD CONSTRAINT "adverse_effect_medication_id_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medication"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "adverse_effect" ADD CONSTRAINT "adverse_effect_source_id_drug_information_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "drug_information_source"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "contraindication" ADD CONSTRAINT "contraindication_medication_id_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medication"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "contraindication" ADD CONSTRAINT "contraindication_ingredient_id_active_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "active_ingredient"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "contraindication" ADD CONSTRAINT "contraindication_source_id_drug_information_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "drug_information_source"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "drug_information_evidence" ADD CONSTRAINT "drug_information_evidence_ZGPUmPPKyWrH_fkey" FOREIGN KEY ("source_id") REFERENCES "drug_information_source"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "drug_information_review" ADD CONSTRAINT "drug_information_review_reviewer_user_id_user_id_fkey" FOREIGN KEY ("reviewer_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD CONSTRAINT "drug_interaction_ingredient_a_id_active_ingredient_id_fkey" FOREIGN KEY ("ingredient_a_id") REFERENCES "active_ingredient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD CONSTRAINT "drug_interaction_ingredient_b_id_active_ingredient_id_fkey" FOREIGN KEY ("ingredient_b_id") REFERENCES "active_ingredient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD CONSTRAINT "drug_interaction_source_id_drug_information_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "drug_information_source"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medication_class" ADD CONSTRAINT "medication_class_medication_id_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medication"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "medication_class" ADD CONSTRAINT "medication_class_class_id_therapeutic_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "therapeutic_class"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medication_ingredient" ADD CONSTRAINT "medication_ingredient_medication_id_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medication"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "medication_ingredient" ADD CONSTRAINT "medication_ingredient_ingredient_id_active_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "active_ingredient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "precaution" ADD CONSTRAINT "precaution_medication_id_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medication"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "precaution" ADD CONSTRAINT "precaution_ingredient_id_active_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "active_ingredient"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "precaution" ADD CONSTRAINT "precaution_source_id_drug_information_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "drug_information_source"("id") ON DELETE RESTRICT;