CREATE TYPE "hiv_diagnosis_status" AS ENUM('PRESUMPTIVE', 'CONFIRMED');--> statement-breakpoint
CREATE TYPE "hiv_test_result" AS ENUM('POSITIVE', 'NEGATIVE', 'INDETERMINATE');--> statement-breakpoint
CREATE TYPE "hiv_test_type" AS ENUM('RAPID_TEST', 'ELISA', 'WESTERN_BLOT', 'IMMUNOBLOT', 'PCR_DNA', 'PCR_RNA', 'OTHER');--> statement-breakpoint
CREATE TYPE "hiv_transmission_mode" AS ENUM('SEXUAL', 'MOTHER_TO_CHILD', 'BLOOD', 'INJECTION_DRUG_USE', 'OCCUPATIONAL', 'UNKNOWN', 'OTHER');--> statement-breakpoint
CREATE TYPE "hiv_type" AS ENUM('HIV_1', 'HIV_2', 'HIV_1_AND_2', 'UNDETERMINED');--> statement-breakpoint
CREATE TABLE "hiv_clinical_stage" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"stage" integer NOT NULL,
	"assessed_on" date NOT NULL,
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retracted_at" timestamp with time zone,
	"retracted_by_user_id" text,
	"retraction_reason" text,
	CONSTRAINT "hiv_clinical_stage_check" CHECK ("stage" BETWEEN 1 AND 4)
);
--> statement-breakpoint
CREATE TABLE "hiv_diagnosis" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"status" "hiv_diagnosis_status" DEFAULT 'PRESUMPTIVE'::"hiv_diagnosis_status" NOT NULL,
	"hiv_type" "hiv_type" DEFAULT 'UNDETERMINED'::"hiv_type" NOT NULL,
	"diagnosed_on" date NOT NULL,
	"confirmed_on" date,
	"care_entry_on" date,
	"transmission_mode" "hiv_transmission_mode",
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hiv_diagnosis_confirmed_check" CHECK ("status" <> 'CONFIRMED' OR "confirmed_on" IS NOT NULL),
	CONSTRAINT "hiv_diagnosis_dates_check" CHECK ("confirmed_on" IS NULL OR "confirmed_on" >= "diagnosed_on")
);
--> statement-breakpoint
CREATE TABLE "hiv_diagnostic_test" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"test_type" "hiv_test_type" NOT NULL,
	"test_name" varchar(255),
	"result" "hiv_test_result" NOT NULL,
	"performed_on" date NOT NULL,
	"laboratory" varchar(255),
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retracted_at" timestamp with time zone,
	"retracted_by_user_id" text,
	"retraction_reason" text
);
--> statement-breakpoint
CREATE INDEX "hiv_clinical_stage_patient_idx" ON "hiv_clinical_stage" ("patient_id","assessed_on");--> statement-breakpoint
CREATE UNIQUE INDEX "hiv_diagnosis_patient_etablissement_unique" ON "hiv_diagnosis" ("patient_id","etablissement_id");--> statement-breakpoint
CREATE INDEX "hiv_diagnostic_test_patient_idx" ON "hiv_diagnostic_test" ("patient_id","performed_on");--> statement-breakpoint
ALTER TABLE "hiv_clinical_stage" ADD CONSTRAINT "hiv_clinical_stage_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_clinical_stage" ADD CONSTRAINT "hiv_clinical_stage_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_clinical_stage" ADD CONSTRAINT "hiv_clinical_stage_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_clinical_stage" ADD CONSTRAINT "hiv_clinical_stage_retracted_by_user_id_user_id_fkey" FOREIGN KEY ("retracted_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_diagnosis" ADD CONSTRAINT "hiv_diagnosis_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_diagnosis" ADD CONSTRAINT "hiv_diagnosis_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_diagnosis" ADD CONSTRAINT "hiv_diagnosis_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_diagnostic_test" ADD CONSTRAINT "hiv_diagnostic_test_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_diagnostic_test" ADD CONSTRAINT "hiv_diagnostic_test_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_diagnostic_test" ADD CONSTRAINT "hiv_diagnostic_test_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_diagnostic_test" ADD CONSTRAINT "hiv_diagnostic_test_retracted_by_user_id_user_id_fkey" FOREIGN KEY ("retracted_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;