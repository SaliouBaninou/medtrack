import { z } from "zod";
import { OI_CERTAINTIES, OI_CONDITION_CODES, OI_STATUSES } from "../services/opportunistic-infection.rules.js";

const optionalDate = z.iso.date("Date invalide.").nullable().optional();
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const infectionParams = z.object({ patientId: z.string().trim().min(1) }).strict();
export const infectionItemParams = z.object({ patientId: z.string().trim().min(1), infectionId: z.string().trim().min(1) }).strict();

/** Création ou correction d'un épisode ; le motif n'est demandé (et obligatoire) qu'à la correction. */
export const infectionSchema = z.object({
  condition: z.enum(OI_CONDITION_CODES),
  otherName: optionalText(255),
  certainty: z.enum(OI_CERTAINTIES),
  status: z.enum(OI_STATUSES),
  site: optionalText(255),
  diagnosisMethod: optionalText(500),
  onsetOn: optionalDate,
  diagnosedOn: z.iso.date("Date du diagnostic invalide."),
  endedOn: optionalDate,
  treatment: optionalText(2000),
  treatmentStartedOn: optionalDate,
  treatmentEndedOn: optionalDate,
  notes: optionalText(4000),
  reason: z.string().trim().min(3, "Indiquez le motif de la modification.").max(1000).optional(),
}).strict();

export const infectionRetractSchema = z.object({ reason: z.string().trim().min(3, "Indiquez pourquoi cette saisie est retirée.").max(500) }).strict();

export type InfectionInput = z.infer<typeof infectionSchema>;
