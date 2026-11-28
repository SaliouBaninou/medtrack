import { z } from "zod";

export const medicationListSchema = z.object({
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  status: z.enum(["ACTIVE", "ARCHIVED", "ALL"]).default("ALL"),
  classId: z.string().trim().min(1).optional(),
  form: z.string().trim().max(100).optional(),
  route: z.string().trim().max(100).optional(),
}).strict();
export const medicationIdSchema = z.object({ id: z.string().min(1) }).strict();
export const createMedicationSchema = z.object({
  brandName: z.string().trim().min(1).max(255),
  inn: z.string().trim().max(255).optional(),
  externalCode: z.string().trim().max(150).optional(),
  manufacturer: z.string().trim().max(255).optional(),
  country: z.string().trim().max(100).optional(),
  dosage: z.string().trim().max(255).optional(),
  form: z.string().trim().max(100).optional(),
  route: z.string().trim().max(100).optional(),
  concentration: z.string().trim().max(100).optional(),
  packaging: z.string().optional(),
  excipients: z.string().optional(),
  indications: z.string().optional(),
  information: z.string().optional(),
  sourceId: z.string().min(1).optional(),
  ingredientIds: z.array(z.string().min(1)).default([]),
  therapeuticClassIds: z.array(z.string().min(1)).default([]),
  adverseEffects: z.array(z.string().trim().min(1).max(1000)).default([]),
  contraindications: z.array(z.string().trim().min(1).max(1000)).default([]),
  precautions: z.array(z.string().trim().min(1).max(1000)).default([]),
}).strict().refine((data) => !(data.adverseEffects.length || data.contraindications.length || data.precautions.length) || Boolean(data.sourceId), { message: "Une source documentaire est obligatoire pour les informations de sécurité." });
export const checkInteractionsSchema = z.object({ medicationIds: z.array(z.string().min(1)).min(2).max(50) }).strict();
export const createSourceSchema = z.object({ name: z.string().trim().min(2).max(255), publisher: z.string().trim().max(255).optional(), documentType: z.string().trim().max(100).optional(), reference: z.string().trim().max(2000).optional(), externalId: z.string().trim().max(255).optional(), publishedAt: z.string().date().optional(), version: z.string().trim().max(100).optional(), license: z.string().trim().max(2000).optional() }).strict();
export const createTherapeuticClassSchema = z.object({ name: z.string().trim().min(2).max(255), description: z.string().trim().max(2000).optional() }).strict();
export const createIngredientSchema = z.object({ normalizedName: z.string().trim().min(2).max(255), kind: z.enum(["DRUG", "PLANT", "SUPPLEMENT", "ALCOHOL", "FOOD"]).default("DRUG"), synonyms: z.array(z.string().trim().min(1).max(255)).default([]), externalId: z.string().trim().max(255).optional(), description: z.string().optional() }).strict();
export const createInteractionSchema = z.object({ ingredientAId: z.string().min(1), ingredientBId: z.string().min(1), interactionType: z.enum(["PHARMACOKINETIC", "PHARMACODYNAMIC", "ADDITIVE_ADVERSE_EFFECT", "ABSORPTION", "METABOLISM", "ELIMINATION", "OTHER"]), severity: z.enum(["CONTRAINDICATED", "NOT_RECOMMENDED", "PRECAUTION", "CONSIDER", "INSUFFICIENT_DATA"]), description: z.string().trim().min(1), mechanism: z.string().optional(), clinicalConsequence: z.string().optional(), recommendation: z.string().optional(), conditions: z.string().optional(), sourceId: z.string().min(1), sourcePublishedAt: z.string().date().optional(), lastVerifiedAt: z.string().datetime().optional() }).strict().refine((v) => v.ingredientAId !== v.ingredientBId, { message: "Une interaction doit concerner deux substances distinctes." });

/** Modifier une substance : sa nature (médicament, plante…) et ses synonymes, qui servent à reconnaître ce que déclarent les patients. */
export const updateIngredientSchema = z.object({
  kind: z.enum(["DRUG", "PLANT", "SUPPLEMENT", "ALCOHOL", "FOOD"]).optional(),
  synonyms: z.array(z.string().trim().min(1).max(255)).max(50).optional(),
  description: z.string().trim().max(2000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, { message: "Rien à modifier." });
/** Revue d'une interaction : validée, rejetée (exclue de toutes les analyses) ou remise à vérifier. */
export const reviewInteractionSchema = z.object({
  status: z.enum(["VALIDATED", "REJECTED", "PENDING_REVIEW"]),
  note: z.string().trim().max(2000).optional(),
}).strict();
