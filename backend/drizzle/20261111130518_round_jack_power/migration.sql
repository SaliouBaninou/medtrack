ALTER TABLE "consultation" ADD COLUMN "diagnosis_id" text;--> statement-breakpoint
CREATE INDEX "consultation_diagnosis_idx" ON "consultation" ("diagnosis_id");--> statement-breakpoint
ALTER TABLE "consultation" ADD CONSTRAINT "consultation_diagnosis_id_patient_diagnosis_id_fkey" FOREIGN KEY ("diagnosis_id") REFERENCES "patient_diagnosis"("id") ON DELETE SET NULL;