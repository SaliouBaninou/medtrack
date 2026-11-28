CREATE TABLE "patient_invitation" (
	"id" text PRIMARY KEY,
	"code_hash" text NOT NULL UNIQUE,
	"doctor_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"accepted_by_user_id" text,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"updated_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "etablissement_id" text;--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "doctor_id" text;--> statement-breakpoint
CREATE INDEX "patient_etablissementId_idx" ON "patient" ("etablissement_id");--> statement-breakpoint
CREATE INDEX "patient_doctorId_idx" ON "patient" ("doctor_id");--> statement-breakpoint
CREATE INDEX "patient_invitation_doctorId_idx" ON "patient_invitation" ("doctor_id");--> statement-breakpoint
ALTER TABLE "patient" ADD CONSTRAINT "patient_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "patient" ADD CONSTRAINT "patient_doctor_id_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "patient_invitation" ADD CONSTRAINT "patient_invitation_doctor_id_doctor_id_fkey" FOREIGN KEY ("doctor_id") REFERENCES "doctor"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "patient_invitation" ADD CONSTRAINT "patient_invitation_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "patient_invitation" ADD CONSTRAINT "patient_invitation_accepted_by_user_id_user_id_fkey" FOREIGN KEY ("accepted_by_user_id") REFERENCES "user"("id") ON DELETE CASCADE;