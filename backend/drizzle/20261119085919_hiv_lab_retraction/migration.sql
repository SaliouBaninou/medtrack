ALTER TABLE "hiv_lab_result" ADD COLUMN "retracted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hiv_lab_result" ADD COLUMN "retracted_by_user_id" text;--> statement-breakpoint
ALTER TABLE "hiv_lab_result" ADD COLUMN "retraction_reason" text;--> statement-breakpoint
ALTER TABLE "hiv_lab_result" ADD CONSTRAINT "hiv_lab_result_retracted_by_user_id_user_id_fkey" FOREIGN KEY ("retracted_by_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;