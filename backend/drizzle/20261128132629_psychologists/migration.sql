CREATE TABLE "psychological_note" (
	"id" text PRIMARY KEY,
	"patient_id" text NOT NULL,
	"etablissement_id" text NOT NULL,
	"author_user_id" text NOT NULL,
	"author_role" varchar(20) NOT NULL,
	"session_at" timestamp with time zone NOT NULL,
	"type" varchar(30) NOT NULL,
	"content" text NOT NULL,
	"plan" text,
	"risk_level" varchar(20),
	"next_session_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "psychologist" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL UNIQUE,
	"etablissement_id" text NOT NULL,
	"title" varchar(100) NOT NULL,
	"department" varchar(100),
	"phone" varchar(20),
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"previous_role" text DEFAULT 'patient' NOT NULL,
	"updated_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "psychologist_id" text;--> statement-breakpoint
CREATE INDEX "patient_psychologistId_idx" ON "patient" ("psychologist_id");--> statement-breakpoint
CREATE INDEX "psychological_note_patient_idx" ON "psychological_note" ("patient_id","session_at");--> statement-breakpoint
CREATE INDEX "psychologist_etablissementId_idx" ON "psychologist" ("etablissement_id");--> statement-breakpoint
ALTER TABLE "patient" ADD CONSTRAINT "patient_psychologist_id_psychologist_id_fkey" FOREIGN KEY ("psychologist_id") REFERENCES "psychologist"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "psychological_note" ADD CONSTRAINT "psychological_note_patient_id_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "psychological_note" ADD CONSTRAINT "psychological_note_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "psychological_note" ADD CONSTRAINT "psychological_note_author_user_id_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "psychologist" ADD CONSTRAINT "psychologist_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "psychologist" ADD CONSTRAINT "psychologist_etablissement_id_etablissement_id_fkey" FOREIGN KEY ("etablissement_id") REFERENCES "etablissement"("id") ON DELETE CASCADE;