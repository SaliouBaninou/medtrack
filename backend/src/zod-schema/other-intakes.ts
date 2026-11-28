import { z } from "zod";

export const INTAKE_CATEGORIES = ["PLANT", "SELF_MEDICATION", "SUPPLEMENT", "ALCOHOL", "OTHER"] as const;
export const INTAKE_FREQUENCIES = ["DAILY", "WEEKLY", "OCCASIONAL"] as const;

export const intakeParams = z.object({ patientId: z.string().trim().min(1), intakeId: z.string().trim().min(1) }).strict();

export const intakeBody = z.object({
  category: z.enum(INTAKE_CATEGORIES),
  name: z.string().trim().min(2, "Indiquez ce que vous prenez (2 caractères au moins).").max(255),
  ingredientId: z.string().trim().min(1).nullish(),
  medicationId: z.string().trim().min(1).nullish(),
  frequency: z.enum(INTAKE_FREQUENCIES),
  details: z.string().trim().max(1000).optional(),
  startedOn: z.iso.date("Date invalide.").optional(),
}).strict().refine((value) => !(value.ingredientId && value.medicationId), { message: "Choisissez une substance ou un médicament, pas les deux." });

/** Modifier la fréquence ou la précision, ou indiquer l'arrêt (`stopped: true`). */
export const intakeUpdateBody = z.object({
  frequency: z.enum(INTAKE_FREQUENCIES).optional(),
  details: z.string().trim().max(1000).optional(),
  stopped: z.literal(true).optional(),
}).strict();

export const intakeSuggestionQuery = z.object({
  category: z.enum(INTAKE_CATEGORIES),
  q: z.string().trim().max(100).default(""),
}).strict();

export type IntakeInput = z.infer<typeof intakeBody>;
export type IntakeUpdateInput = z.infer<typeof intakeUpdateBody>;
