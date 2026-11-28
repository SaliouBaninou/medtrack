import { z } from "zod";

const textField = (label: string, max = 100) => z.string().trim().min(2, `${label} doit contenir au moins 2 caractères.`).max(max, `${label} ne peut pas dépasser ${max} caractères.`);

export const createInternSchema = z.object({
  name: textField("Le nom complet", 255),
  email: z.string().trim().toLowerCase().max(255).pipe(z.email("Adresse e-mail invalide.")),
  trainingLevel: textField("Le niveau de formation"),
  department: textField("Le service"),
  phone: z.string().trim().min(8).max(20).optional().or(z.literal("")),
  status: z.enum(["active", "inactive", "suspended"]).default("active"),
}).strict();

export const updateInternSchema = createInternSchema.omit({ name: true, email: true });
export const internIdSchema = z.object({ id: z.string().trim().min(1) }).strict();

export const internFilterSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(255).optional(),
}).strict();

export const assignmentParamsSchema = z.object({ patientId: z.string().trim().min(1) }).strict();
export const assignmentIdParamsSchema = z.object({ patientId: z.string().trim().min(1), assignmentId: z.string().trim().min(1) }).strict();
export const createAssignmentSchema = z.object({ internId: z.string().trim().min(1, "Le stagiaire est requis.") }).strict();

export const internLookupQuery = z.object({ email: z.string().trim().toLowerCase().max(255).pipe(z.email("Adresse e-mail invalide.")) }).strict();
export const internPatientsParams = z.object({ internId: z.string().trim().min(1) }).strict();
export const internPatientsBody = z.object({
  patientIds: z.array(z.string().trim().min(1)).min(1, "Sélectionnez au moins un patient.").max(100, "100 patients au maximum par opération."),
}).strict();

export type CreateInternInput = z.infer<typeof createInternSchema>;
export type UpdateInternInput = z.infer<typeof updateInternSchema>;
export type InternFilterInput = z.infer<typeof internFilterSchema>;
