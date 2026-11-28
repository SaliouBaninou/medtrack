import { z } from "zod";

/** Choix du patient sur le texte de consentement en vigueur (`version`). Le suivi médical ne peut qu'être accepté. */
export const consentChoiceBody = z.object({
  version: z.string().trim().min(1).max(20),
  care: z.literal(true).optional(),
  research: z.boolean().optional(),
  aiAssist: z.boolean().optional(),
}).strict().refine((value) => value.care !== undefined || value.research !== undefined || value.aiAssist !== undefined, "Indiquez au moins un consentement.");

export const auditListQuery = z.object({
  outcome: z.enum(["SUCCESS", "DENIED"]).optional(),
  action: z.string().trim().max(50).optional(),
  patientId: z.string().trim().max(255).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

export const deleteAccountBody = z.object({ confirmation: z.string().trim().min(1).max(20) }).strict();

export type DeleteAccountInput = z.infer<typeof deleteAccountBody>;
export type ConsentChoiceInput = z.infer<typeof consentChoiceBody>;
export type AuditListInput = z.infer<typeof auditListQuery>;
