CREATE TYPE "hiv_lab_type" AS ENUM('VIRAL_LOAD', 'CD4');--> statement-breakpoint
ALTER TYPE "alert_type" ADD VALUE 'VIROLOGICAL';--> statement-breakpoint
ALTER TYPE "alert_type" ADD VALUE 'LOW_CD4';--> statement-breakpoint
CREATE TABLE "hiv_lab_result" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"type" "hiv_lab_type" NOT NULL,
	"value" integer,
	"below_detection" boolean DEFAULT false NOT NULL,
	"detection_limit" integer,
	"sampled_on" date NOT NULL,
	"laboratory" varchar(255),
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hiv_lab_result_value_check" CHECK (("value" IS NOT NULL AND "value" >= 0 AND NOT "below_detection") OR ("value" IS NULL AND "below_detection" AND "type" = 'VIRAL_LOAD'))
);
--> statement-breakpoint
CREATE INDEX "hiv_lab_result_patient_idx" ON "hiv_lab_result" ("patient_id","type","sampled_on");--> statement-breakpoint
ALTER TABLE "hiv_lab_result" ADD CONSTRAINT "hiv_lab_result_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_lab_result" ADD CONSTRAINT "hiv_lab_result_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "hiv_lab_result" ADD CONSTRAINT "hiv_lab_result_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;