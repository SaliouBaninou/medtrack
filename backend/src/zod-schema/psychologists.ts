import { z } from "zod";

const textField = (label: string, max = 100) => z.string().trim().min(2, `${label} doit contenir au moins 2 caractères.`).max(max, `${label} ne peut pas dépasser ${max} caractères.`);

export const createPsychologistSchema = z.object({
  name: textField("Le nom complet", 255),
  email: z.string().trim().toLowerCase().max(255).pipe(z.email("Adresse e-mail invalide.")),
  title: textField("La fonction"),
  department: textField("Le service").optional().or(z.literal("")),
  phone: z.string().trim().min(8).max(20).optional().or(z.literal("")),
  status: z.enum(["active", "inactive"]).default("active"),
}).strict();

export const updatePsychologistSchema = createPsychologistSchema.omit({ name: true, email: true });
export const psychologistIdSchema = z.object({ id: z.string().trim().min(1) }).strict();
export const psychologistFilterSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(255).optional(),
}).strict();

export const patientPsychologistParams = z.object({ patientId: z.string().trim().min(1) }).strict();
/** null retire le lien. */
export const patientPsychologistBody = z.object({ psychologistId: z.string().trim().min(1).nullable() }).strict();

export const psychNoteTypes = ["SESSION", "EVALUATION", "FOLLOW_UP", "CRISIS", "OTHER"] as const;
export const psychRiskLevels = ["NONE", "LOW", "MODERATE", "HIGH"] as const;
export const createPsychNoteSchema = z.object({
  sessionAt: z.iso.datetime(),
  type: z.enum(psychNoteTypes),
  content: z.string().trim().min(2, "Le contenu est obligatoire.").max(10000),
  plan: z.string().trim().max(4000).optional(),
  riskLevel: z.enum(psychRiskLevels).optional(),
  nextSessionOn: z.iso.date().optional(),
}).strict();

export type CreatePsychologistInput = z.infer<typeof createPsychologistSchema>;
export type UpdatePsychologistInput = z.infer<typeof updatePsychologistSchema>;
export type PsychologistFilterInput = z.infer<typeof psychologistFilterSchema>;
export type CreatePsychNoteInput = z.infer<typeof createPsychNoteSchema>;
