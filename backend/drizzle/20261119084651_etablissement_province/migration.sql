CREATE TYPE "province" AS ENUM('ESTUAIRE', 'HAUT_OGOOUE', 'MOYEN_OGOOUE', 'NGOUNIE', 'NYANGA', 'OGOOUE_IVINDO', 'OGOOUE_LOLO', 'OGOOUE_MARITIME', 'WOLEU_NTEM');--> statement-breakpoint
ALTER TABLE "etablissement" ADD COLUMN "province" "province";--> statement-breakpoint
ALTER TABLE "etablissement" ADD COLUMN "city" varchar(100);