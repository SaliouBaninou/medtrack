import { z } from "zod";

const optionalDate = z.iso.date("Date invalide.").nullable().optional();
const diagnosisFields = {
  status: z.enum(["PRESUMPTIVE", "CONFIRMED"]),
  hivType: z.enum(["HIV_1", "HIV_2", "HIV_1_AND_2", "UNDETERMINED"]),
  diagnosedOn: z.iso.date("Date du premier test positif invalide."),
  confirmedOn: optionalDate,
  careEntryOn: optionalDate,
  transmissionMode: z.enum(["SEXUAL", "MOTHER_TO_CHILD", "BLOOD", "INJECTION_DRUG_USE", "OCCUPATIONAL", "UNKNOWN", "OTHER"]).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
};

export const hivDiagnosisParams = z.object({ patientId: z.string().trim().min(1) }).strict();
/** Création : tous les champs ; modification : motif obligatoire (historique des corrections). */
export const saveHivDiagnosisSchema = z.object({ ...diagnosisFields, reason: z.string().trim().min(3, "Indiquez le motif de la modification.").max(1000).optional() }).strict();

export const hivTestSchema = z.object({
  testType: z.enum(["RAPID_TEST", "ELISA", "WESTERN_BLOT", "IMMUNOBLOT", "PCR_DNA", "PCR_RNA", "OTHER"]),
  testName: z.string().trim().max(255).optional(),
  result: z.enum(["POSITIVE", "NEGATIVE", "INDETERMINATE"]),
  performedOn: z.iso.date("Date du test invalide."),
  laboratory: z.string().trim().max(255).optional(),
  notes: z.string().trim().max(2000).optional(),
}).strict();

export const hivStageSchema = z.object({
  stage: z.number().int().min(1).max(4),
  assessedOn: z.iso.date("Date d'évaluation invalide."),
  notes: z.string().trim().max(2000).optional(),
}).strict();

export const hivDiagnosisItemParams = z.object({ patientId: z.string().trim().min(1), itemId: z.string().trim().min(1) }).strict();
export const hivRetractSchema = z.object({ reason: z.string().trim().min(3, "Indiquez pourquoi cette saisie est retirée.").max(500) }).strict();

export type SaveHivDiagnosisInput = z.infer<typeof saveHivDiagnosisSchema>;
export type HivTestInput = z.infer<typeof hivTestSchema>;
export type HivStageInput = z.infer<typeof hivStageSchema>;
