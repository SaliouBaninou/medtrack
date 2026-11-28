CREATE TYPE "audit_outcome" AS ENUM('SUCCESS', 'DENIED');--> statement-breakpoint
CREATE TYPE "consent_action" AS ENUM('GRANTED', 'REVOKED');--> statement-breakpoint
CREATE TYPE "consent_type" AS ENUM('CARE', 'RESEARCH');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" text PRIMARY KEY,
	"actor_user_id" text,
	"actor_role" varchar(60),
	"patient_id" text,
	"etablissement_id" text,
	"action" varchar(50) NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" text,
	"outcome" "audit_outcome" DEFAULT 'SUCCESS'::"audit_outcome" NOT NULL,
	"reason" varchar(60),
	"ip" varchar(64),
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "patient_consent" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"type" "consent_type" NOT NULL,
	"action" "consent_action" NOT NULL,
	"text_version" varchar(20) NOT NULL,
	"actor_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "audit_log_patient_idx" ON "audit_log" ("patient_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_actor_idx" ON "audit_log" ("actor_user_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_etablissement_idx" ON "audit_log" ("etablissement_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_outcome_idx" ON "audit_log" ("outcome","created_at");--> statement-breakpoint
CREATE INDEX "patient_consent_patient_idx" ON "patient_consent" ("patient_id","type","created_at");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "patient_consent" ADD CONSTRAINT "patient_consent_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "patient_consent" ADD CONSTRAINT "patient_consent_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
-- Reprise de l'historique : medical_record_audit_log est recopié tel quel (tout y est réussi). L'ancienne table est conservée, plus alimentée.
INSERT INTO "audit_log" ("id", "actor_user_id", "patient_id", "etablissement_id", "action", "entity_type", "entity_id", "outcome", "metadata", "created_at")
SELECT l."id", l."actor_user_id", l."patient_id", p."etablissement_id", l."action", l."entity_type", l."entity_id", 'SUCCESS', '{"source":"medical_record_audit_log"}'::jsonb, l."created_at" AT TIME ZONE 'UTC'
FROM "medical_record_audit_log" l LEFT JOIN "patient" p ON p."id" = l."patient_id"
ON CONFLICT ("id") DO NOTHING;
