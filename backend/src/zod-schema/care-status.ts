import { z } from "zod";
import { CARE_STATUSES } from "../services/care-status.rules.js";

export const careStatusParams = z.object({ patientId: z.string().trim().min(1) }).strict();

export const careStatusSchema = z.object({
  status: z.enum(CARE_STATUSES),
  effectiveOn: z.iso.date("Date d'effet invalide."),
  reason: z.string().trim().min(3, "Indiquez le motif du changement.").max(1000),
  details: z.string().trim().max(500).nullable().optional(),
  correction: z.boolean().optional().default(false),
}).strict();

export const fileNumberSchema = z.object({
  fileNumber: z.string().trim().max(50, "Le numéro de dossier est limité à 50 caractères.").nullable(),
  reason: z.string().trim().min(3, "Indiquez le motif de la modification.").max(1000).optional(),
}).strict();

export type CareStatusInput = z.infer<typeof careStatusSchema>;
export type FileNumberInput = z.infer<typeof fileNumberSchema>;
