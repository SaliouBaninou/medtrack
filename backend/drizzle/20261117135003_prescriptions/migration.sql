CREATE TABLE "prescription" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"doctor_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"diagnosis_id" text,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"instructions" text,
	"status_reason" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prescription_item" (
	"id" text PRIMARY KEY,
	"prescription_id" text NOT NULL,
	"lineage_id" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"medication_id" text NOT NULL,
	"dose_quantity" varchar(50) NOT NULL,
	"dose_unit" varchar(50) NOT NULL,
	"schedule" jsonb NOT NULL,
	"instructions" text,
	"valid_from" timestamp DEFAULT now() NOT NULL,
	"valid_to" timestamp,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prescription_safety_override" (
	"id" text PRIMARY KEY,
	"prescription_id" text NOT NULL,
	"doctor_id" text NOT NULL,
	"findings" jsonb NOT NULL,
	"justification" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "prescription_patient_idx" ON "prescription" ("patient_id");--> statement-breakpoint
CREATE INDEX "prescription_etablissement_idx" ON "prescription" ("etablissement_id");--> statement-breakpoint
CREATE INDEX "prescription_doctor_idx" ON "prescription" ("doctor_id");--> statement-breakpoint
CREATE INDEX "prescription_item_prescription_idx" ON "prescription_item" ("prescription_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prescription_item_current_unique" ON "prescription_item" ("lineage_id") WHERE "valid_to" IS NULL;--> statement-breakpoint
CREATE INDEX "prescription_safety_override_prescription_idx" ON "prescription_safety_override" ("prescription_id");--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_doctor_id_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_diagnosis_id_patient_diagnosis_id_fkey" FOREIGN KEY ("diagnosis_id") REFERENCES "patient_diagnosis"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "prescription" ADD CONSTRAINT "prescription_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "prescription_item" ADD CONSTRAINT "prescription_item_prescription_id_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescription"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "prescription_item" ADD CONSTRAINT "prescription_item_medication_id_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medication"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "prescription_item" ADD CONSTRAINT "prescription_item_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "prescription_safety_override" ADD CONSTRAINT "prescription_safety_override_IDrbJZYlavUA_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescription"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "prescription_safety_override" ADD CONSTRAINT "prescription_safety_override_doctor_id_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor"("id") ON DELETE RESTRICT;