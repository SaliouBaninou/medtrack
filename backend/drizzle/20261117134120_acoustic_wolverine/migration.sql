CREATE TABLE "intern" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL UNIQUE,
	"etablissement_id" text NOT NULL,
	"training_level" varchar(100) NOT NULL,
	"department" varchar(100) NOT NULL,
	"phone" varchar(20),
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"previous_role" text DEFAULT 'patient' NOT NULL,
	"updated_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "patient_assignment" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"intern_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"assigned_by_doctor_id" text NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"ended_at" timestamp,
	"ended_by_user_id" text
);
--> statement-breakpoint
ALTER TABLE "consultation" ADD COLUMN "etablissement_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "medical_history" ADD COLUMN "etablissement_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "patient_allergy" ADD COLUMN "etablissement_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "patient_diagnosis" ADD COLUMN "etablissement_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "vital_sign" ADD COLUMN "etablissement_id" text NOT NULL;--> statement-breakpoint
CREATE INDEX "consultation_etablissement_idx" ON "consultation" ("etablissement_id");--> statement-breakpoint
CREATE INDEX "intern_etablissementId_idx" ON "intern" ("etablissement_id");--> statement-breakpoint
CREATE INDEX "medical_history_etablissement_idx" ON "medical_history" ("etablissement_id");--> statement-breakpoint
CREATE INDEX "patient_allergy_etablissement_idx" ON "patient_allergy" ("etablissement_id");--> statement-breakpoint
CREATE INDEX "patient_assignment_patient_idx" ON "patient_assignment" ("patient_id");--> statement-breakpoint
CREATE INDEX "patient_assignment_intern_idx" ON "patient_assignment" ("intern_id");--> statement-breakpoint
CREATE UNIQUE INDEX "patient_assignment_active_unique" ON "patient_assignment" ("patient_id","intern_id") WHERE "ended_at" IS NULL;--> statement-breakpoint
CREATE INDEX "patient_diagnosis_etablissement_idx" ON "patient_diagnosis" ("etablissement_id");--> statement-breakpoint
CREATE INDEX "vital_sign_etablissement_idx" ON "vital_sign" ("etablissement_id");--> statement-breakpoint
ALTER TABLE "consultation" ADD CONSTRAINT "consultation_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "intern" ADD CONSTRAINT "intern_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "intern" ADD CONSTRAINT "intern_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "medical_history" ADD CONSTRAINT "medical_history_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_allergy" ADD CONSTRAINT "patient_allergy_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_assignment" ADD CONSTRAINT "patient_assignment_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "patient_assignment" ADD CONSTRAINT "patient_assignment_intern_id_intern_id_fkey" FOREIGN KEY ("intern_id") REFERENCES "intern"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_assignment" ADD CONSTRAINT "patient_assignment_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_assignment" ADD CONSTRAINT "patient_assignment_assigned_by_doctor_id_doctor_id_fkey" FOREIGN KEY ("assigned_by_doctor_id") REFERENCES "doctor"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_assignment" ADD CONSTRAINT "patient_assignment_ended_by_user_id_user_id_fkey" FOREIGN KEY ("ended_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "patient_diagnosis" ADD CONSTRAINT "patient_diagnosis_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "vital_sign" ADD CONSTRAINT "vital_sign_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;