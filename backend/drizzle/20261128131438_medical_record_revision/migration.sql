CREATE TABLE "medical_record_revision" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" text NOT NULL,
	"changed_fields" text[] NOT NULL,
	"previous_values" jsonb NOT NULL,
	"new_values" jsonb NOT NULL,
	"reason" text NOT NULL,
	"actor_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "medical_record_revision_entity_idx" ON "medical_record_revision" ("entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "medical_record_revision_patient_idx" ON "medical_record_revision" ("patient_id","created_at");--> statement-breakpoint
ALTER TABLE "medical_record_revision" ADD CONSTRAINT "medical_record_revision_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medical_record_revision" ADD CONSTRAINT "medical_record_revision_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "medical_record_revision" ADD CONSTRAINT "medical_record_revision_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;