ALTER TABLE "patient"
ADD COLUMN IF NOT EXISTS "doctor_id" text REFERENCES "doctor"("id") ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "patient_doctorId_idx" ON "patient" USING btree ("doctor_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "patient_invitation" (
  "id" text PRIMARY KEY NOT NULL,
  "code_hash" text NOT NULL UNIQUE,
  "doctor_id" text NOT NULL REFERENCES "doctor"("id") ON DELETE CASCADE,
  "etablissement_id" text NOT NULL REFERENCES "etablissement"("id") ON DELETE CASCADE,
  "accepted_by_user_id" text REFERENCES "user"("id") ON DELETE CASCADE,
  "expires_at" timestamp NOT NULL,
  "used_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "patient_invitation_doctorId_idx" ON "patient_invitation" USING btree ("doctor_id");
