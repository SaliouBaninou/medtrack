CREATE TYPE "care_status" AS ENUM('ACTIVE', 'TRANSFERRED_OUT', 'LOST_TO_FOLLOW_UP', 'STOPPED', 'DECEASED');--> statement-breakpoint
CREATE SEQUENCE "public"."patient_code_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "patient_care_status_event" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"previous_status" "care_status" NOT NULL,
	"status" "care_status" NOT NULL,
	"effective_on" date NOT NULL,
	"reason" text NOT NULL,
	"details" varchar(500),
	"correction" boolean DEFAULT false NOT NULL,
	"actor_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "code" varchar(20) DEFAULT ('MT-' || lpad(nextval('patient_code_seq')::text, 6, '0')) NOT NULL;--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "file_number" varchar(50);--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "care_status" "care_status" DEFAULT 'ACTIVE'::"care_status" NOT NULL;--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "care_status_since" date;--> statement-breakpoint
ALTER TABLE "patient" ADD CONSTRAINT "patient_code_key" UNIQUE("code");--> statement-breakpoint
CREATE UNIQUE INDEX "patient_file_number_unique" ON "patient" ("etablissement_id","file_number");--> statement-breakpoint
CREATE INDEX "patient_care_status_idx" ON "patient" ("care_status");--> statement-breakpoint
CREATE INDEX "patient_care_status_event_patient_idx" ON "patient_care_status_event" ("patient_id","created_at");--> statement-breakpoint
ALTER TABLE "patient_care_status_event" ADD CONSTRAINT "patient_care_status_event_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_care_status_event" ADD CONSTRAINT "patient_care_status_event_uDodOfyIqRYv_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_care_status_event" ADD CONSTRAINT "patient_care_status_event_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;