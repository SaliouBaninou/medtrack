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
const interactionContent = {
  interactionType: z.enum(["PHARMACOKINETIC", "PHARMACODYNAMIC", "ADDITIVE_ADVERSE_EFFECT", "ABSORPTION", "METABOLISM", "ELIMINATION", "OTHER"]),
  severity: z.enum(["CONTRAINDICATED", "NOT_RECOMMENDED", "PRECAUTION", "CONSIDER", "INSUFFICIENT_DATA"]),
  description: z.string().trim().min(1).max(4000),
  mechanism: z.string().trim().max(4000).optional(), clinicalConsequence: z.string().trim().max(4000).optional(),
  recommendation: z.string().trim().max(4000).optional(), conditions: z.string().trim().max(2000).optional(),
  sourceId: z.string().min(1), sourcePublishedAt: z.string().date().optional(),
};
/** Interaction : substance A × substance B, ou substance A × toute une classe thérapeutique (P4). */
export const createInteractionSchema = z.object({ ingredientAId: z.string().min(1), ingredientBId: z.string().min(1).optional(), classBId: z.string().min(1).optional(), ...interactionContent, lastVerifiedAt: z.string().datetime().optional() }).strict()
  .refine((v) => Boolean(v.ingredientBId) !== Boolean(v.classBId), { message: "Indiquez soit une seconde substance, soit une classe thérapeutique." })
  .refine((v) => v.ingredientAId !== v.ingredientBId, { message: "Une interaction doit concerner deux substances distinctes." });
/** Correction du contenu (la paire ne change pas : créez une autre interaction) ; motif obligatoire, retour en relecture. */
export const updateInteractionSchema = z.object({ ...interactionContent, reason: z.string().trim().min(3, "Indiquez le motif de la correction.").max(1000) }).strict();
/** Import d'un fichier CSV préparé à partir d'une source réelle ; `dryRun` pour vérifier sans rien enregistrer. */
export const importInteractionsSchema = z.object({ sourceId: z.string().min(1), csv: z.string().min(1).max(2_000_000), dryRun: z.boolean().default(true) }).strict();
export const criteriaSchema = z.object({
  criteria: z.object({
    minAge: z.number().int().min(0).max(130).optional(), maxAge: z.number().int().min(0).max(130).optional(),
    sex: z.enum(["F", "M"]).optional(), activeTuberculosis: z.boolean().optional(),
  }).strict().refine((c) => c.minAge === undefined || c.maxAge === undefined || c.minAge <= c.maxAge, { message: "L'âge minimal dépasse l'âge maximal." }).nullable(),
  reason: z.string().trim().min(3, "Indiquez le motif.").max(1000),
}).strict();
export const knowledgeEntityParams = z.object({ entity: z.enum(["contraindications", "precautions"]), id: z.string().min(1) }).strict();
export const referentBody = z.object({ referent: z.boolean() }).strict();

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
