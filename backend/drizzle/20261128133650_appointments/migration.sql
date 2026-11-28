CREATE TYPE "appointment_status" AS ENUM('SCHEDULED', 'COMPLETED', 'MISSED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "appointment_type" AS ENUM('CONSULTATION', 'FOLLOW_UP', 'LAB_TEST', 'TREATMENT_RENEWAL', 'PSYCHOLOGICAL', 'OTHER');--> statement-breakpoint
ALTER TYPE "alert_type" ADD VALUE 'MISSED_APPOINTMENT';--> statement-breakpoint
CREATE TABLE "appointment" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"professional_user_id" text NOT NULL,
	"type" "appointment_type" NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"duration_minutes" integer DEFAULT 30 NOT NULL,
	"location" varchar(255),
	"reason" text,
	"status" "appointment_status" DEFAULT 'SCHEDULED'::"appointment_status" NOT NULL,
	"status_note" text,
	"status_changed_at" timestamp with time zone,
	"status_changed_by_user_id" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "appointment_duration_check" CHECK ("duration_minutes" BETWEEN 5 AND 480)
);
--> statement-breakpoint
CREATE INDEX "appointment_patient_time_idx" ON "appointment" ("patient_id","scheduled_at");--> statement-breakpoint
CREATE INDEX "appointment_professional_time_idx" ON "appointment" ("professional_user_id","scheduled_at");--> statement-breakpoint
CREATE INDEX "appointment_etablissement_status_idx" ON "appointment" ("etablissement_id","status","scheduled_at");--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_professional_user_id_user_id_fkey" FOREIGN KEY ("professional_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_status_changed_by_user_id_user_id_fkey" FOREIGN KEY ("status_changed_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;