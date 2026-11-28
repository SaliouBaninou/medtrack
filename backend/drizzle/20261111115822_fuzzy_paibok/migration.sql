CREATE TABLE "consultation" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"doctor_id" text NOT NULL,
	"occurred_at" timestamp NOT NULL,
	"reason" text NOT NULL,
	"symptoms" text,
	"history" text,
	"examination" text,
	"diagnostic_hypothesis" text,
	"conclusion" text,
	"plan" text,
	"recommendations" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "medical_history" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"type" varchar(50) NOT NULL,
	"description" text NOT NULL,
	"started_at" date,
	"ended_at" date,
	"status" varchar(30) DEFAULT 'HISTORICAL' NOT NULL,
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "medical_record" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL UNIQUE,
	"etablissement_id" text NOT NULL,
	"record_number" varchar(50) NOT NULL UNIQUE,
	"status" varchar(30) DEFAULT 'ACTIVE' NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "medical_record_audit_log" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"actor_user_id" text NOT NULL,
	"action" varchar(50) NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patient_allergy" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"allergy_type" varchar(50) NOT NULL,
	"substance" varchar(255) NOT NULL,
	"manifestations" text,
	"severity" varchar(30),
	"discovered_at" date,
	"information_source" text,
	"status" varchar(30) DEFAULT 'SUSPECTED' NOT NULL,
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patient_diagnosis" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"name" varchar(255) NOT NULL,
	"code" varchar(100),
	"description" text,
	"diagnosed_at" date,
	"status" varchar(30) DEFAULT 'ACTIVE' NOT NULL,
	"certainty" varchar(30) DEFAULT 'CONFIRMED' NOT NULL,
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vital_sign" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"measurement_type" varchar(50) NOT NULL,
	"value" varchar(100) NOT NULL,
	"unit" varchar(30) NOT NULL,
	"measured_at" timestamp NOT NULL,
	"source" varchar(100),
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "consultation_patient_date_idx" ON "consultation" ("patient_id","occurred_at");--> statement-breakpoint
CREATE INDEX "medical_history_patient_date_idx" ON "medical_history" ("patient_id","created_at");--> statement-breakpoint
CREATE INDEX "medical_record_etablissement_idx" ON "medical_record" ("etablissement_id");--> statement-breakpoint
CREATE INDEX "medical_record_audit_patient_date_idx" ON "medical_record_audit_log" ("patient_id","created_at");--> statement-breakpoint
CREATE INDEX "patient_allergy_patient_idx" ON "patient_allergy" ("patient_id");--> statement-breakpoint
CREATE INDEX "patient_diagnosis_patient_idx" ON "patient_diagnosis" ("patient_id");--> statement-breakpoint
CREATE INDEX "vital_sign_patient_date_idx" ON "vital_sign" ("patient_id","measured_at");--> statement-breakpoint
ALTER TABLE "consultation" ADD CONSTRAINT "consultation_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "consultation" ADD CONSTRAINT "consultation_doctor_id_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "consultation" ADD CONSTRAINT "consultation_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medical_history" ADD CONSTRAINT "medical_history_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medical_history" ADD CONSTRAINT "medical_history_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medical_record" ADD CONSTRAINT "medical_record_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medical_record" ADD CONSTRAINT "medical_record_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medical_record" ADD CONSTRAINT "medical_record_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medical_record_audit_log" ADD CONSTRAINT "medical_record_audit_log_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medical_record_audit_log" ADD CONSTRAINT "medical_record_audit_log_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_allergy" ADD CONSTRAINT "patient_allergy_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_allergy" ADD CONSTRAINT "patient_allergy_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_diagnosis" ADD CONSTRAINT "patient_diagnosis_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_diagnosis" ADD CONSTRAINT "patient_diagnosis_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "vital_sign" ADD CONSTRAINT "vital_sign_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "vital_sign" ADD CONSTRAINT "vital_sign_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;