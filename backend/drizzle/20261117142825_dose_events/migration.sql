CREATE TYPE "dose_event_type" AS ENUM('TAKEN', 'NOT_TAKEN', 'SNOOZED');--> statement-breakpoint
CREATE TYPE "dose_reason_code" AS ENUM('FORGOT', 'SIDE_EFFECT', 'FEELS_BETTER', 'FEELS_WORSE', 'FEAR_SIDE_EFFECTS', 'OUT_OF_STOCK', 'NO_ACCESS', 'SCHEDULE_HARD', 'COST', 'VOLUNTARY_STOP', 'OTHER');--> statement-breakpoint
CREATE TABLE "dose_event" (
	"id" text PRIMARY KEY,
	"scheduled_dose_id" text NOT NULL,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"type" "dose_event_type" NOT NULL,
	"device_time" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source" varchar(20) NOT NULL,
	"resulting_status" "dose_status" NOT NULL,
	"actor_user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dose_event_reason" (
	"id" text PRIMARY KEY,
	"dose_event_id" text NOT NULL,
	"code" "dose_reason_code" NOT NULL,
	"detail" text
);
--> statement-breakpoint
ALTER TABLE "scheduled_dose" ADD COLUMN "responded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "scheduled_dose" ADD COLUMN "delay_minutes" integer;--> statement-breakpoint
ALTER TABLE "scheduled_dose" ADD COLUMN "snooze_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "dose_event_dose_idx" ON "dose_event" ("scheduled_dose_id");--> statement-breakpoint
CREATE INDEX "dose_event_patient_time_idx" ON "dose_event" ("patient_id","received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "dose_event_reason_unique" ON "dose_event_reason" ("dose_event_id","code");--> statement-breakpoint
ALTER TABLE "dose_event" ADD CONSTRAINT "dose_event_scheduled_dose_id_scheduled_dose_id_fkey" FOREIGN KEY ("scheduled_dose_id") REFERENCES "scheduled_dose"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "dose_event" ADD CONSTRAINT "dose_event_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "dose_event" ADD CONSTRAINT "dose_event_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "dose_event" ADD CONSTRAINT "dose_event_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "dose_event_reason" ADD CONSTRAINT "dose_event_reason_dose_event_id_dose_event_id_fkey" FOREIGN KEY ("dose_event_id") REFERENCES "dose_event"("id") ON DELETE RESTRICT;