import { z } from "zod";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "L'heure doit être au format HH:MM.");
const times = z.array(time).min(1, "Au moins une heure de prise est requise.").max(12, "12 prises par jour au maximum.")
  .refine((values) => new Set(values).size === values.length, "Une même heure ne peut pas être saisie deux fois.");

/** Plannings du MVP (v1.1) : heures fixes chaque jour, certains jours de la semaine (1 = lundi … 7 = dimanche), ou tous les N jours. */
export const scheduleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("DAILY"), times }).strict(),
  z.object({
    type: z.literal("WEEKLY"),
    days: z.array(z.number().int().min(1).max(7)).min(1, "Choisissez au moins un jour.").max(7)
      .refine((values) => new Set(values).size === values.length, "Un même jour ne peut pas être saisi deux fois."),
    times,
  }).strict(),
  z.object({ type: z.literal("INTERVAL"), everyDays: z.number().int().min(2, "Intervalle de 2 jours minimum.").max(30), times }).strict(),
]);

export const prescriptionItemSchema = z.object({
  /** Présent quand la ligne existe déjà (modification) ; absent pour une nouvelle ligne. */
  lineageId: z.string().trim().min(1).optional(),
  medicationId: z.string().trim().min(1, "Le médicament est requis."),
  doseQuantity: z.string().trim().min(1, "La quantité est requise.").max(50),
  doseUnit: z.string().trim().min(1, "L'unité est requise.").max(50),
  schedule: scheduleSchema,
  instructions: z.string().trim().max(1000).optional(),
}).strict();

export const safetyOverrideSchema = z.object({
  justification: z.string().trim().min(10, "La justification doit contenir au moins 10 caractères.").max(2000),
  acknowledgedKeys: z.array(z.string().min(1)).max(500),
}).strict();

export const prescriptionBodySchema = z.object({
  diagnosisId: z.string().trim().min(1).nullable().optional(),
  startDate: z.iso.date("Date de début invalide."),
  endDate: z.iso.date("Date de fin invalide.").nullable().optional(),
  instructions: z.string().trim().max(2000).optional(),
  items: z.array(prescriptionItemSchema).min(1, "L'ordonnance doit contenir au moins un médicament.").max(20),
  safetyOverride: safetyOverrideSchema.optional(),
  /** Création en brouillon (P2.8) : aucune prise, invisible du patient, validation ultérieure. Ignoré en modification. */
  asDraft: z.boolean().optional(),
  /** Ligne thérapeutique ARV (1, 2 ou 3) : obligatoire si l'ordonnance contient un ARV. */
  treatmentLine: z.number().int().min(1).max(3).nullable().optional(),
  /** Cause du passage à une autre ligne que celle en vigueur. */
  lineChange: z.object({
    reason: z.enum(["TREATMENT_FAILURE", "ADVERSE_EFFECTS", "INTERACTIONS", "STOCK_OUT", "SIMPLIFICATION", "OTHER"]),
    note: z.string().trim().max(1000).optional(),
  }).strict().optional(),
}).strict().refine((data) => !data.endDate || data.endDate >= data.startDate, { message: "La date de fin doit être postérieure à la date de début.", path: ["endDate"] });

export const prescriptionStatusSchema = z.object({
  status: z.enum(["ACTIVE", "PAUSED", "CANCELLED"]),
  reason: z.string().trim().max(1000).optional(),
}).strict().refine((data) => data.status === "ACTIVE" || (data.reason?.length ?? 0) >= 3, { message: "Un motif est obligatoire pour une pause ou un arrêt.", path: ["reason"] });

export const safetyCheckSchema = z.object({
  medicationIds: z.array(z.string().trim().min(1)).min(1).max(20),
  excludePrescriptionId: z.string().trim().min(1).optional(),
}).strict();

export const patientPrescriptionParams = z.object({ patientId: z.string().trim().min(1) }).strict();
export const prescriptionParams = z.object({ patientId: z.string().trim().min(1), prescriptionId: z.string().trim().min(1) }).strict();
export const doctorPrescriptionsQuery = z.object({ status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "COMPLETED", "CANCELLED", "ALL"]).default("ALL") }).strict();

/** Validation d'un brouillon : justification des alertes et cause d'un changement de ligne ARV, comme à la création. */
export const validatePrescriptionSchema = z.object({
  safetyOverride: safetyOverrideSchema.optional(),
  lineChange: z.object({
    reason: z.enum(["TREATMENT_FAILURE", "ADVERSE_EFFECTS", "INTERACTIONS", "STOCK_OUT", "SIMPLIFICATION", "OTHER"]),
    note: z.string().trim().max(1000).optional(),
  }).strict().optional(),
}).strict();
export type ValidatePrescriptionInput = z.infer<typeof validatePrescriptionSchema>;

export type Schedule = z.infer<typeof scheduleSchema>;
export type PrescriptionItemInput = z.infer<typeof prescriptionItemSchema>;
export type PrescriptionBody = z.infer<typeof prescriptionBodySchema>;
export type SafetyOverrideInput = z.infer<typeof safetyOverrideSchema>;
