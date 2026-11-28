CREATE TYPE "dose_status" AS ENUM('PENDING', 'TAKEN', 'TAKEN_LATE', 'NOT_TAKEN', 'MISSED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "scheduled_dose" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"prescription_id" text NOT NULL,
	"prescription_item_id" text NOT NULL,
	"medication_id" text NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"local_date" date NOT NULL,
	"local_time" varchar(5) NOT NULL,
	"time_zone" varchar(64) NOT NULL,
	"response_deadline_at" timestamp with time zone NOT NULL,
	"status" "dose_status" DEFAULT 'PENDING'::"dose_status" NOT NULL,
	"status_changed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "time_zone" varchar(64) DEFAULT 'Africa/Dakar' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "scheduled_dose_item_time_unique" ON "scheduled_dose" ("prescription_item_id","scheduled_at");--> statement-breakpoint
CREATE INDEX "scheduled_dose_patient_time_idx" ON "scheduled_dose" ("patient_id","scheduled_at");--> statement-breakpoint
CREATE INDEX "scheduled_dose_prescription_time_idx" ON "scheduled_dose" ("prescription_id","scheduled_at");--> statement-breakpoint
CREATE INDEX "scheduled_dose_pending_deadline_idx" ON "scheduled_dose" ("response_deadline_at") WHERE "status" = 'PENDING';--> statement-breakpoint
ALTER TABLE "scheduled_dose" ADD CONSTRAINT "scheduled_dose_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "scheduled_dose" ADD CONSTRAINT "scheduled_dose_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "scheduled_dose" ADD CONSTRAINT "scheduled_dose_prescription_id_prescription_id_fkey" FOREIGN KEY ("prescription_id") REFERENCES "prescription"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "scheduled_dose" ADD CONSTRAINT "scheduled_dose_prescription_item_id_prescription_item_id_fkey" FOREIGN KEY ("prescription_item_id") REFERENCES "prescription_item"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "scheduled_dose" ADD CONSTRAINT "scheduled_dose_medication_id_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medication"("id") ON DELETE RESTRICT;