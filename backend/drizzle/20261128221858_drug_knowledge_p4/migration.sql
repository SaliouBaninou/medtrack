CREATE TABLE "drug_information_revision" (
	"id" text PRIMARY KEY,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" text NOT NULL,
	"changed_fields" jsonb NOT NULL,
	"previous_values" jsonb NOT NULL,
	"new_values" jsonb NOT NULL,
	"reason" text NOT NULL,
	"actor_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contraindication" ADD COLUMN "criteria" jsonb;--> statement-breakpoint
ALTER TABLE "doctor" ADD COLUMN "drug_referent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD COLUMN "class_b_id" text;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD COLUMN "created_by_user_id" text;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD COLUMN "updated_by_user_id" text;--> statement-breakpoint
ALTER TABLE "drug_interaction" ALTER COLUMN "ingredient_b_id" DROP NOT NULL;--> statement-breakpoint
DROP INDEX "drug_interaction_pair_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "drug_interaction_pair_unique" ON "drug_interaction" (LEAST("ingredient_a_id", "ingredient_b_id"),GREATEST("ingredient_a_id", "ingredient_b_id")) WHERE "ingredient_b_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "drug_information_revision_entity_idx" ON "drug_information_revision" ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "drug_interaction_class_unique" ON "drug_interaction" ("ingredient_a_id","class_b_id") WHERE "class_b_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "drug_information_revision" ADD CONSTRAINT "drug_information_revision_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD CONSTRAINT "drug_interaction_class_b_id_therapeutic_class_id_fkey" FOREIGN KEY ("class_b_id") REFERENCES "therapeutic_class"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD CONSTRAINT "drug_interaction_created_by_user_id_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD CONSTRAINT "drug_interaction_updated_by_user_id_user_id_fkey" FOREIGN KEY ("updated_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "drug_interaction" ADD CONSTRAINT "drug_interaction_target_check" CHECK (("ingredient_b_id" IS NULL) <> ("class_b_id" IS NULL));