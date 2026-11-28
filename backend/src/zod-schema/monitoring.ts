import { z } from "zod";

export const patientParams = z.object({ patientId: z.string().trim().min(1) }).strict();
export const adherenceQuery = z.object({ days: z.coerce.number().int().refine((value) => [7, 14, 30].includes(value), "Période : 7, 14 ou 30 jours.").default(30) }).strict();

export const sideEffectBody = z.object({
  description: z.string().trim().min(3, "Décrivez ce que vous ressentez (3 caractères au moins).").max(2000),
  severity: z.enum(["MILD", "MODERATE", "SEVERE"]),
  medicationId: z.string().trim().min(1).optional(),
  doseId: z.string().trim().min(1).optional(),
  startedOn: z.iso.date("Date invalide.").optional(),
}).strict();
export const sideEffectParams = z.object({ patientId: z.string().trim().min(1), reportId: z.string().trim().min(1) }).strict();
export const sideEffectReviewBody = z.object({ note: z.string().trim().max(2000).optional() }).strict();

export const alertListQuery = z.object({ status: z.enum(["ACTIVE", "OPEN", "ACKNOWLEDGED", "RESOLVED"]).default("ACTIVE") }).strict();
export const alertParams = z.object({ alertId: z.string().trim().min(1) }).strict();
export const alertActionBody = z.object({
  action: z.enum(["ACKNOWLEDGE", "RESOLVE"]),
  note: z.string().trim().max(2000).optional(),
}).strict();

export type SideEffectInput = z.infer<typeof sideEffectBody>;
export type AlertActionInput = z.infer<typeof alertActionBody>;

/** Résultat biologique VIH saisi par le médecin : valeur, ou charge virale « indétectable » (sous le seuil du laboratoire). */
export const hivLabBody = z.object({
  type: z.enum(["VIRAL_LOAD", "CD4"]),
  value: z.number().int().min(0).max(100_000_000).nullish(),
  belowDetection: z.boolean().default(false),
  detectionLimit: z.number().int().min(1).max(10_000).nullish(),
  sampledOn: z.iso.date("Date invalide."),
  laboratory: z.string().trim().max(255).optional(),
  notes: z.string().trim().max(2000).optional(),
}).strict()
  .refine((body) => body.belowDetection ? body.type === "VIRAL_LOAD" && body.value == null : body.value != null, { message: "Indiquez une valeur, ou « indétectable » pour une charge virale." })
  .refine((body) => body.sampledOn <= new Date().toISOString().slice(0, 10), { message: "La date de prélèvement ne peut pas être dans le futur." });
export type HivLabInput = z.infer<typeof hivLabBody>;

export const hivLabParams = z.object({ patientId: z.string().trim().min(1), resultId: z.string().trim().min(1) }).strict();
export const hivLabRetractBody = z.object({ reason: z.string().trim().min(3, "Indiquez pourquoi ce résultat est retiré (3 caractères au moins).").max(500) }).strict();
export type HivLabRetractInput = z.infer<typeof hivLabRetractBody>;
