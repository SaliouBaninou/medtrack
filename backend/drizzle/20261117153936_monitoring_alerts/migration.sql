CREATE TYPE "alert_severity" AS ENUM('LOW', 'MEDIUM', 'HIGH');--> statement-breakpoint
CREATE TYPE "alert_status" AS ENUM('OPEN', 'ACKNOWLEDGED', 'RESOLVED');--> statement-breakpoint
CREATE TYPE "alert_type" AS ENUM('CONSECUTIVE_MISSED', 'LOW_ADHERENCE', 'SIDE_EFFECT');--> statement-breakpoint
CREATE TYPE "side_effect_severity" AS ENUM('MILD', 'MODERATE', 'SEVERE');--> statement-breakpoint
CREATE TYPE "side_effect_status" AS ENUM('NEW', 'REVIEWED');--> statement-breakpoint
CREATE TABLE "alert" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"type" "alert_type" NOT NULL,
	"severity" "alert_severity" NOT NULL,
	"status" "alert_status" DEFAULT 'OPEN'::"alert_status" NOT NULL,
	"title" varchar(255) NOT NULL,
	"message" text NOT NULL,
	"data" jsonb,
	"side_effect_report_id" text,
	"acknowledged_at" timestamp with time zone,
	"acknowledged_by_user_id" text,
	"resolved_at" timestamp with time zone,
	"resolved_by_user_id" text,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "alert_event" (
	"id" text PRIMARY KEY,
	"alert_id" text NOT NULL,
	"action" varchar(30) NOT NULL,
	"actor_user_id" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "side_effect_report" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"medication_id" text,
	"scheduled_dose_id" text,
	"description" text NOT NULL,
	"severity" "side_effect_severity" NOT NULL,
	"started_on" date,
	"status" "side_effect_status" DEFAULT 'NEW'::"side_effect_status" NOT NULL,
	"reviewed_by_user_id" text,
	"reviewed_at" timestamp with time zone,
	"doctor_note" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "alert_etablissement_status_idx" ON "alert" ("etablissement_id","status");--> statement-breakpoint
CREATE INDEX "alert_patient_idx" ON "alert" ("patient_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "alert_active_rule_unique" ON "alert" ("patient_id","type") WHERE "status" <> 'RESOLVED' AND "type" <> 'SIDE_EFFECT';--> statement-breakpoint
CREATE UNIQUE INDEX "alert_side_effect_unique" ON "alert" ("side_effect_report_id");--> statement-breakpoint
CREATE INDEX "alert_event_alert_idx" ON "alert_event" ("alert_id","created_at");--> statement-breakpoint
CREATE INDEX "side_effect_report_patient_idx" ON "side_effect_report" ("patient_id","created_at");--> statement-breakpoint
CREATE INDEX "side_effect_report_etablissement_status_idx" ON "side_effect_report" ("etablissement_id","status");--> statement-breakpoint
ALTER TABLE "alert" ADD CONSTRAINT "alert_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "alert" ADD CONSTRAINT "alert_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "alert" ADD CONSTRAINT "alert_side_effect_report_id_side_effect_report_id_fkey" FOREIGN KEY ("side_effect_report_id") REFERENCES "side_effect_report"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "alert" ADD CONSTRAINT "alert_acknowledged_by_user_id_user_id_fkey" FOREIGN KEY ("acknowledged_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "alert" ADD CONSTRAINT "alert_resolved_by_user_id_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "alert_event" ADD CONSTRAINT "alert_event_alert_id_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "alert"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "alert_event" ADD CONSTRAINT "alert_event_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "side_effect_report" ADD CONSTRAINT "side_effect_report_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "side_effect_report" ADD CONSTRAINT "side_effect_report_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "side_effect_report" ADD CONSTRAINT "side_effect_report_medication_id_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "medication"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "side_effect_report" ADD CONSTRAINT "side_effect_report_scheduled_dose_id_scheduled_dose_id_fkey" FOREIGN KEY ("scheduled_dose_id") REFERENCES "scheduled_dose"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "side_effect_report" ADD CONSTRAINT "side_effect_report_reviewed_by_user_id_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "side_effect_report" ADD CONSTRAINT "side_effect_report_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;