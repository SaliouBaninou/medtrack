CREATE TYPE "oi_certainty" AS ENUM('SUSPECTED', 'CONFIRMED');--> statement-breakpoint
CREATE TYPE "oi_condition" AS ENUM('TUBERCULOSIS_PULMONARY', 'TUBERCULOSIS_EXTRAPULMONARY', 'PNEUMOCYSTIS_PNEUMONIA', 'SEVERE_BACTERIAL_PNEUMONIA', 'CRYPTOCOCCOSIS', 'CEREBRAL_TOXOPLASMOSIS', 'ORAL_CANDIDIASIS', 'OESOPHAGEAL_CANDIDIASIS', 'ORAL_HAIRY_LEUKOPLAKIA', 'HERPES_ZOSTER', 'CHRONIC_HERPES_SIMPLEX', 'KAPOSI_SARCOMA', 'CMV_DISEASE', 'CHRONIC_CRYPTOSPORIDIOSIS', 'DISSEMINATED_NTM', 'PML', 'HIV_WASTING_SYNDROME', 'OTHER');--> statement-breakpoint
CREATE TYPE "oi_status" AS ENUM('ACTIVE', 'RESOLVED', 'RULED_OUT');--> statement-breakpoint
CREATE TABLE "opportunistic_infection" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"condition" "oi_condition" NOT NULL,
	"other_name" varchar(255),
	"certainty" "oi_certainty" NOT NULL,
	"status" "oi_status" DEFAULT 'ACTIVE'::"oi_status" NOT NULL,
	"site" varchar(255),
	"diagnosis_method" varchar(500),
	"onset_on" date,
	"diagnosed_on" date NOT NULL,
	"ended_on" date,
	"treatment" text,
	"treatment_started_on" date,
	"treatment_ended_on" date,
	"notes" text,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retracted_at" timestamp with time zone,
	"retracted_by_user_id" text,
	"retraction_reason" text,
	CONSTRAINT "opportunistic_infection_other_check" CHECK ("condition" <> 'OTHER' OR "other_name" IS NOT NULL),
	CONSTRAINT "opportunistic_infection_end_check" CHECK (("status" = 'ACTIVE') = ("ended_on" IS NULL)),
	CONSTRAINT "opportunistic_infection_dates_check" CHECK (("ended_on" IS NULL OR "ended_on" >= "diagnosed_on") AND ("onset_on" IS NULL OR "onset_on" <= "diagnosed_on") AND ("treatment_ended_on" IS NULL OR ("treatment_started_on" IS NOT NULL AND "treatment_ended_on" >= "treatment_started_on")))
);
--> statement-breakpoint
CREATE INDEX "opportunistic_infection_patient_idx" ON "opportunistic_infection" ("patient_id","diagnosed_on");--> statement-breakpoint
ALTER TABLE "opportunistic_infection" ADD CONSTRAINT "opportunistic_infection_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "opportunistic_infection" ADD CONSTRAINT "opportunistic_infection_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "opportunistic_infection" ADD CONSTRAINT "opportunistic_infection_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "opportunistic_infection" ADD CONSTRAINT "opportunistic_infection_retracted_by_user_id_user_id_fkey" FOREIGN KEY ("retracted_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;