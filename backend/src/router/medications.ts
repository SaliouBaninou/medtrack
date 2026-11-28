import { Router } from "express";
import { reevaluateAllIntakeAlerts } from "../services/other-intakes.js";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { canEditKnowledge, importPairKey, mapImportRows, parseCsv, reviewRefusal, type KnowledgeActor } from "../services/drug-knowledge.rules.js";
import { recordAudit } from "../services/audit.js";
import type { infer as Infer } from "zod";
import { randomUUID } from "node:crypto";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "../db/index.js";
import { activeIngredient, adverseEffect, contraindication, drugInformationEvidence, drugInformationReview, drugInformationSource, drugInteraction, medication, medicationClass, medicationIngredient, precaution, therapeuticClass, doctor, drugInformationRevision, etablissement, user } from "../db/schema.js";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { normalizeText } from "../utils/text.js";
import { checkPrescriptionSafety } from "../services/drug-safety.js";
import { checkInteractionsSchema, createIngredientSchema, createInteractionSchema, criteriaSchema, importInteractionsSchema, knowledgeEntityParams, referentBody, updateInteractionSchema, createMedicationSchema, createSourceSchema, createTherapeuticClassSchema, medicationIdSchema, medicationListSchema, updateIngredientSchema, reviewInteractionSchema } from "../zod-schema/medications.js";

const router = Router();
// Le catalogue est partagé entre établissements : les médecins le consultent pour prescrire et l'alimentent.
// La suppression définitive et la saisie d'interactions restent réservées au superadmin (requireRole laisse toujours passer le superadmin).
const read = [requireAuthentication, requireRole("admin", "medecin")];
const write = [requireAuthentication, requireRole("superadmin")];
const catalogWrite = [requireAuthentication, requireRole("admin", "medecin")];
const normalize = normalizeText;

async function persistMedication(data: Infer<typeof createMedicationSchema>, id: string, update: boolean) {
  const statements: BatchItem<"pg">[] = [];
  if (update) {
    statements.push(db.update(medication).set({ brandName: data.brandName, inn: data.inn || null, externalCode: data.externalCode || null, manufacturer: data.manufacturer || null, country: data.country || null, dosage: data.dosage || null, form: data.form || null, route: data.route || null, concentration: data.concentration || null, packaging: data.packaging || null, excipients: data.excipients || null, indications: data.indications || null, information: data.information || null, updatedAt: new Date() }).where(eq(medication.id, id)));
    statements.push(db.delete(medicationIngredient).where(eq(medicationIngredient.medicationId, id)));
    statements.push(db.delete(medicationClass).where(eq(medicationClass.medicationId, id)));
  } else {
    statements.push(db.insert(medication).values({ id, brandName: data.brandName, inn: data.inn || null, externalCode: data.externalCode || null, manufacturer: data.manufacturer || null, country: data.country || null, dosage: data.dosage || null, form: data.form || null, route: data.route || null, concentration: data.concentration || null, packaging: data.packaging || null, excipients: data.excipients || null, indications: data.indications || null, information: data.information || null }));
  }
  const ingredientIds = [...new Set(data.ingredientIds)];
  if (ingredientIds.length) statements.push(db.insert(medicationIngredient).values(ingredientIds.map((ingredientId) => ({ medicationId: id, ingredientId }))));
  const classIds = [...new Set(data.therapeuticClassIds)];
  if (classIds.length) statements.push(db.insert(medicationClass).values(classIds.map((classId) => ({ medicationId: id, classId }))));
  if (data.sourceId) {
    statements.push(db.insert(drugInformationEvidence).values({ id: randomUUID(), entityType: "MEDICATION", entityId: id, sourceId: data.sourceId, note: update ? "Source documentaire ajoutée lors de la modification de la fiche." : "Source documentaire fournie lors de la création de la fiche." }));
    if (data.adverseEffects.length) statements.push(db.insert(adverseEffect).values(data.adverseEffects.map((name) => ({ id: randomUUID(), medicationId: id, name, sourceId: data.sourceId!, status: "PENDING_REVIEW" }))));
    if (data.contraindications.length) statements.push(db.insert(contraindication).values(data.contraindications.map((description) => ({ id: randomUUID(), medicationId: id, category: "GENERAL", description, sourceId: data.sourceId!, status: "PENDING_REVIEW" }))));
    if (data.precautions.length) statements.push(db.insert(precaution).values(data.precautions.map((description) => ({ id: randomUUID(), medicationId: id, category: "GENERAL", description, sourceId: data.sourceId!, status: "PENDING_REVIEW" }))));
  }
  await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
}

router.get("/medications", ...read, validate({ query: medicationListSchema }), async (req, res) => {
  const { search, page, limit, status, classId, form, route } = (res.locals as typeof res.locals & { validatedQuery: Infer<typeof medicationListSchema> }).validatedQuery;
  const conditions = [];
  if (status !== "ALL") conditions.push(eq(medication.status, status));
  if (form) conditions.push(ilike(medication.form, form));
  if (route) conditions.push(ilike(medication.route, route));
  if (classId) conditions.push(sql`EXISTS (SELECT 1 FROM medication_class mc WHERE mc.medication_id = ${medication.id} AND mc.class_id = ${classId})`);
  if (search) { const term = `%${search}%`; conditions.push(or(ilike(medication.brandName, term), ilike(medication.inn, term), ilike(medication.externalCode, term), ilike(medication.manufacturer, term), sql`unaccent(${medication.brandName}) ILIKE unaccent(${term})`, sql`EXISTS (SELECT 1 FROM medication_ingredient mi JOIN active_ingredient ai ON ai.id=mi.ingredient_id WHERE mi.medication_id=${medication.id} AND (unaccent(ai.normalized_name) ILIKE unaccent(${term}) OR EXISTS (SELECT 1 FROM unnest(ai.synonyms) s WHERE unaccent(s) ILIKE unaccent(${term}))))`)); }
  const where = conditions.length ? and(...conditions) : undefined;
  const items = await db.select().from(medication).where(where).orderBy(asc(medication.brandName)).limit(limit).offset((page - 1) * limit);
  const count = await db.select({ count: sql<number>`count(*)::int` }).from(medication).where(where);
  const classes = items.length ? await db.select({ medicationId: medicationClass.medicationId, name: therapeuticClass.name, code: therapeuticClass.code }).from(medicationClass).innerJoin(therapeuticClass, eq(medicationClass.classId, therapeuticClass.id)).where(inArray(medicationClass.medicationId, items.map((item) => item.id))) : [];
  // classCodes : classes de référence (ARV, antituberculeux…) utilisées par le formulaire d'ordonnance (ligne ARV).
  const itemsWithClasses = items.map((item) => {
    const own = classes.filter((entry) => entry.medicationId === item.id);
    return { ...item, therapeuticClasses: own.map((entry) => entry.name), classCodes: own.flatMap((entry) => entry.code ? [entry.code] : []) };
  });
  res.json({ success: true, items: itemsWithClasses, total: count[0]?.count ?? 0, page, limit });
});
router.get("/medications/:id", ...read, validate({ params: medicationIdSchema }), async (req, res) => {
  const [item] = await db.select().from(medication).where(eq(medication.id, String(req.params.id)));
  if (!item) return res.status(404).json({ success: false, message: "Médicament introuvable." });
  const ingredients = await db.select({ id: activeIngredient.id, normalizedName: activeIngredient.normalizedName, quantity: medicationIngredient.quantity, unit: medicationIngredient.unit }).from(medicationIngredient).innerJoin(activeIngredient, eq(medicationIngredient.ingredientId, activeIngredient.id)).where(eq(medicationIngredient.medicationId, item.id));
  const adverseEffects = await db.select().from(adverseEffect).where(eq(adverseEffect.medicationId, item.id));
  const contraindications = await db.select().from(contraindication).where(eq(contraindication.medicationId, item.id));
  const precautions = await db.select().from(precaution).where(eq(precaution.medicationId, item.id));
  const sources = await db.select({ id: drugInformationSource.id, name: drugInformationSource.name, publisher: drugInformationSource.publisher, reference: drugInformationSource.reference, status: drugInformationSource.status, note: drugInformationEvidence.note }).from(drugInformationEvidence).innerJoin(drugInformationSource, eq(drugInformationEvidence.sourceId, drugInformationSource.id)).where(and(eq(drugInformationEvidence.entityType, "MEDICATION"), eq(drugInformationEvidence.entityId, item.id)));
  const classes = await db.select({ id: therapeuticClass.id, name: therapeuticClass.name, code: therapeuticClass.code }).from(medicationClass).innerJoin(therapeuticClass, eq(medicationClass.classId, therapeuticClass.id)).where(eq(medicationClass.medicationId, item.id));
  return res.json({ success: true, item: { ...item, ingredients, classes, adverseEffects, contraindications, precautions, sources } });
});
router.post("/medications", ...catalogWrite, validate({ body: createMedicationSchema }), async (req, res) => {
  const data = req.body as Infer<typeof createMedicationSchema>;
  if (data.sourceId) {
    const [source] = await db.select({ id: drugInformationSource.id }).from(drugInformationSource).where(eq(drugInformationSource.id, data.sourceId));
    if (!source) return res.status(400).json({ success: false, message: "La source documentaire indiquée n'existe pas." });
  }
  const id = randomUUID();
  await persistMedication(data, id, false);
  return res.status(201).json({ success: true, id });
});
router.put("/medications/:id", ...catalogWrite, validate({ params: medicationIdSchema, body: createMedicationSchema }), async (req, res) => {
  const id = String(req.params.id);
  const data = req.body as Infer<typeof createMedicationSchema>;
  const [existing] = await db.select({ id: medication.id }).from(medication).where(eq(medication.id, id));
  if (!existing) return res.status(404).json({ success: false, message: "Médicament introuvable." });
  if (data.sourceId) {
    const [source] = await db.select({ id: drugInformationSource.id }).from(drugInformationSource).where(eq(drugInformationSource.id, data.sourceId));
    if (!source) return res.status(400).json({ success: false, message: "La source documentaire indiquée n'existe pas." });
  }
  await persistMedication(data, id, true);
  return res.json({ success: true, id });
});
const isForeignKeyViolation = (error: unknown): boolean => {
  const candidate = error as { code?: unknown; cause?: unknown } | null;
  return candidate?.code === "23503" || (candidate?.cause ? isForeignKeyViolation(candidate.cause) : false);
};
router.delete("/medications/:id", ...write, validate({ params: medicationIdSchema }), async (req, res) => {
  try {
    const [deleted] = await db.delete(medication).where(eq(medication.id, String(req.params.id))).returning({ id: medication.id });
    if (!deleted) return res.status(404).json({ success: false, message: "Médicament introuvable." });
    return res.json({ success: true });
  } catch (error) {
    // Une fiche déjà prescrite, déclarée ou documentée est référencée ailleurs : on l'archive au lieu de la supprimer.
    if (isForeignKeyViolation(error)) return res.status(409).json({ success: false, code: "MEDICATION_IN_USE", message: "Ce médicament est utilisé (ordonnances, prises ou données de sécurité) : il ne peut pas être supprimé. Archivez-le pour qu'il ne soit plus prescrit." });
    throw error;
  }
});
// Archivée, une fiche n'est plus proposée à la prescription ; les ordonnances existantes la conservent.
router.patch("/medications/:id/archive", ...catalogWrite, validate({ params: medicationIdSchema }), async (req, res) => {
  const [updated] = await db.update(medication).set({ status: "ARCHIVED", archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(medication.id, String(req.params.id)), eq(medication.status, "ACTIVE"))).returning({ id: medication.id });
  if (!updated) return res.status(404).json({ success: false, message: "Médicament introuvable ou déjà archivé." });
  return res.json({ success: true });
});
router.patch("/medications/:id/restore", ...catalogWrite, validate({ params: medicationIdSchema }), async (req, res) => {
  const [updated] = await db.update(medication).set({ status: "ACTIVE", archivedAt: null, updatedAt: new Date() }).where(and(eq(medication.id, String(req.params.id)), eq(medication.status, "ARCHIVED"))).returning({ id: medication.id });
  if (!updated) return res.status(404).json({ success: false, message: "Médicament introuvable ou déjà actif." });
  return res.json({ success: true });
});
router.get("/drug-information-sources", ...read, async (_req, res) => {
  const items = await db.select().from(drugInformationSource).orderBy(asc(drugInformationSource.name));
  return res.json({ success: true, items });
});
router.post("/drug-information-sources", ...catalogWrite, validate({ body: createSourceSchema }), async (req, res) => {
  const data = req.body as Infer<typeof createSourceSchema>;
  const [item] = await db.insert(drugInformationSource).values({ id: randomUUID(), name: data.name, publisher: data.publisher || null, documentType: data.documentType || null, reference: data.reference || null, externalId: data.externalId || null, publishedAt: data.publishedAt || null, version: data.version || null, license: data.license || null, status: "PENDING_REVIEW" }).returning();
  return res.status(201).json({ success: true, item });
});
router.get("/therapeutic-classes", ...read, async (_req, res) => {
  const items = await db.select().from(therapeuticClass).orderBy(asc(therapeuticClass.name));
  return res.json({ success: true, items });
});
router.post("/therapeutic-classes", ...catalogWrite, validate({ body: createTherapeuticClassSchema }), async (req, res) => {
  const data = req.body as Infer<typeof createTherapeuticClassSchema>;
  const [existing] = await db.select({ id: therapeuticClass.id }).from(therapeuticClass).where(ilike(therapeuticClass.name, data.name));
  if (existing) return res.status(409).json({ success: false, message: "Cette catégorie existe déjà." });
  const [item] = await db.insert(therapeuticClass).values({ id: randomUUID(), name: data.name, description: data.description || null }).returning();
  return res.status(201).json({ success: true, item });
});
router.get("/active-ingredients", ...read, async (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const items = await db.select().from(activeIngredient).where(search ? or(ilike(activeIngredient.normalizedName, `%${search}%`), sql`EXISTS (SELECT 1 FROM unnest(${activeIngredient.synonyms}) s WHERE unaccent(s) ILIKE unaccent(${`%${search}%`}))`) : undefined).orderBy(asc(activeIngredient.normalizedName)).limit(100);
  res.json({ success: true, items });
});
router.post("/active-ingredients", ...catalogWrite, validate({ body: createIngredientSchema }), async (req, res) => {
  const data = req.body as Infer<typeof createIngredientSchema>;
  const canonical = normalize(data.normalizedName);
  const [existing] = await db.select().from(activeIngredient).where(eq(activeIngredient.normalizedName, canonical));
  if (existing) return res.status(409).json({ success: false, message: "Une substance avec ce nom normalisé existe déjà.", item: existing });
  const [item] = await db.insert(activeIngredient).values({ id: randomUUID(), normalizedName: canonical, synonyms: data.synonyms, kind: data.kind, externalId: data.externalId || null, description: data.description || null }).returning();
  return res.status(201).json({ success: true, item });
});
router.patch("/active-ingredients/:id", ...catalogWrite, validate({ params: medicationIdSchema, body: updateIngredientSchema }), async (req, res) => {
  const data = req.body as Infer<typeof updateIngredientSchema>;
  const [item] = await db.update(activeIngredient).set({ ...data, updatedAt: new Date() }).where(eq(activeIngredient.id, String(req.params.id))).returning();
  if (!item) return res.status(404).json({ success: false, message: "Substance introuvable." });
  return res.json({ success: true, item });
});
/* ---------- Base documentaire des interactions (P4) ---------- */

const reviewer = alias(user, "reviewer_user");
const editor = alias(user, "editor_user");
const ingredientB = alias(activeIngredient, "ingredient_b");

/** Superadmin, ou médecin actif désigné référent pharmacovigilance. */
const loadKnowledgeActor = async (sessionUser: { id: string; role?: string | null }): Promise<KnowledgeActor> => {
  const isSuperadmin = String(sessionUser.role ?? "").split(",").map((role) => role.trim()).includes("superadmin");
  const [profile] = await db.select({ drugReferent: doctor.drugReferent, status: doctor.status }).from(doctor).where(eq(doctor.userId, sessionUser.id)).limit(1);
  return { userId: sessionUser.id, isSuperadmin, isReferent: Boolean(profile?.drugReferent && profile.status === "active") };
};
const forbidden = { success: false, message: "Seuls le superadmin et les référents pharmacovigilance alimentent la base documentaire." };
/** Toute évolution de la base relance l'analyse des patients : prises déclarées ET traitements en cours. */
const reanalyze = () => { void reevaluateAllIntakeAlerts().catch((error) => console.error("Réanalyse des interactions impossible.", error)); };
const sourceExists = async (sourceId: string) => Boolean((await db.select({ id: drugInformationSource.id }).from(drugInformationSource).where(eq(drugInformationSource.id, sourceId)).limit(1))[0]);
/** Catalogue de démonstration présent (données fictives du script seed-medication-demo). */
const demoCatalogPresent = async () => Boolean((await db.select({ id: medication.id }).from(medication).where(sql`${medication.externalCode} LIKE 'DEMO-ONLY-%'`).limit(1))[0]);

router.get("/drug-knowledge/status", ...read, async (_req, res) => {
  const actor = await loadKnowledgeActor(res.locals.user!);
  res.json({ success: true, demoCatalog: await demoCatalogPresent(), canEdit: canEditKnowledge(actor), isSuperadmin: actor.isSuperadmin, userId: actor.userId });
});

router.get("/drug-interactions", ...read, async (_req, res) => {
  const items = await db.select({
    interaction: drugInteraction, sourceName: drugInformationSource.name, sourcePublisher: drugInformationSource.publisher, sourceReference: drugInformationSource.reference,
    ingredientA: activeIngredient.normalizedName, ingredientB: ingredientB.normalizedName, classB: therapeuticClass.name,
    createdByName: user.name, updatedByName: editor.name,
  }).from(drugInteraction).innerJoin(drugInformationSource, eq(drugInteraction.sourceId, drugInformationSource.id))
    .innerJoin(activeIngredient, eq(activeIngredient.id, drugInteraction.ingredientAId))
    .leftJoin(ingredientB, eq(ingredientB.id, drugInteraction.ingredientBId))
    .leftJoin(therapeuticClass, eq(therapeuticClass.id, drugInteraction.classBId))
    .leftJoin(user, eq(user.id, drugInteraction.createdByUserId))
    .leftJoin(editor, eq(editor.id, drugInteraction.updatedByUserId))
    .orderBy(asc(drugInteraction.severity));
  res.json({ success: true, items });
});

router.post("/drug-interactions", ...catalogWrite, validate({ body: createInteractionSchema }), async (req, res) => {
  const actor = await loadKnowledgeActor(res.locals.user!);
  if (!canEditKnowledge(actor)) return res.status(403).json(forbidden);
  const data = req.body as Infer<typeof createInteractionSchema>;
  if (!(await sourceExists(data.sourceId))) return res.status(400).json({ success: false, message: "La source documentaire indiquée n'existe pas." });
  // Paire substance × substance rangée dans l'ordre ; substance × classe telle quelle.
  const [a, b] = data.ingredientBId ? (data.ingredientAId < data.ingredientBId ? [data.ingredientAId, data.ingredientBId] : [data.ingredientBId, data.ingredientAId]) : [data.ingredientAId, null];
  try {
    const [item] = await db.insert(drugInteraction).values({
      id: randomUUID(), ingredientAId: a!, ingredientBId: b, classBId: data.classBId ?? null, interactionType: data.interactionType, severity: data.severity, description: data.description,
      mechanism: data.mechanism || null, clinicalConsequence: data.clinicalConsequence || null, recommendation: data.recommendation || null, conditions: data.conditions || null,
      sourceId: data.sourceId, sourcePublishedAt: data.sourcePublishedAt || null, status: "PENDING_REVIEW", createdByUserId: actor.userId,
    }).returning();
    reanalyze();
    return res.status(201).json({ success: true, item, message: "Interaction enregistrée « à vérifier » : une autre personne doit la valider." });
  } catch (error) {
    if ((error as { code?: string; cause?: { code?: string } }).code === "23505" || (error as { cause?: { code?: string } }).cause?.code === "23505") return res.status(409).json({ success: false, message: "Cette paire possède déjà une interaction documentée : corrigez-la plutôt." });
    throw error;
  }
});

const INTERACTION_FIELDS = ["interactionType", "severity", "description", "mechanism", "clinicalConsequence", "recommendation", "conditions", "sourceId", "sourcePublishedAt"] as const;

/** Correction du contenu : historique (anciennes/nouvelles valeurs, motif), retour « à vérifier », nouvelle validation par une autre personne. */
router.put("/drug-interactions/:id", ...catalogWrite, validate({ params: medicationIdSchema, body: updateInteractionSchema }), async (req, res) => {
  const actor = await loadKnowledgeActor(res.locals.user!);
  if (!canEditKnowledge(actor)) return res.status(403).json(forbidden);
  const { reason, ...data } = req.body as Infer<typeof updateInteractionSchema>;
  const id = String(req.params.id);
  const [current] = await db.select().from(drugInteraction).where(eq(drugInteraction.id, id)).limit(1);
  if (!current) return res.status(404).json({ success: false, message: "Interaction introuvable." });
  if (!(await sourceExists(data.sourceId))) return res.status(400).json({ success: false, message: "La source documentaire indiquée n'existe pas." });
  const next = { ...data, mechanism: data.mechanism || null, clinicalConsequence: data.clinicalConsequence || null, recommendation: data.recommendation || null, conditions: data.conditions || null, sourcePublishedAt: data.sourcePublishedAt || null };
  const changed = INTERACTION_FIELDS.filter((field) => (current[field] ?? null) !== (next[field] ?? null));
  if (!changed.length) return res.status(400).json({ success: false, code: "NO_CHANGE", message: "Aucune modification." });
  const pick = (source: Record<string, unknown>) => Object.fromEntries(changed.map((field) => [field, source[field] ?? null]));
  await db.batch([
    db.insert(drugInformationRevision).values({ id: randomUUID(), entityType: "DRUG_INTERACTION", entityId: id, changedFields: changed, previousValues: pick(current), newValues: pick(next), reason, actorUserId: actor.userId }),
    db.insert(drugInformationReview).values({ id: randomUUID(), entityType: "DRUG_INTERACTION", entityId: id, previousStatus: current.status, newStatus: "PENDING_REVIEW", reviewerUserId: actor.userId, note: `Correction : ${reason}` }),
    db.update(drugInteraction).set({ ...next, status: "PENDING_REVIEW", updatedByUserId: actor.userId, updatedAt: new Date() }).where(eq(drugInteraction.id, id)),
  ]);
  reanalyze();
  return res.json({ success: true, message: "Interaction corrigée : elle repasse « à vérifier » et doit être validée par une autre personne.", changedFields: changed });
});

router.get("/drug-interactions/:id/history", ...read, validate({ params: medicationIdSchema }), async (req, res) => {
  const id = String(req.params.id);
  const [revisions, reviews] = await Promise.all([
    db.select({ revision: drugInformationRevision, actorName: user.name }).from(drugInformationRevision).innerJoin(user, eq(user.id, drugInformationRevision.actorUserId))
      .where(and(eq(drugInformationRevision.entityType, "DRUG_INTERACTION"), eq(drugInformationRevision.entityId, id))).orderBy(desc(drugInformationRevision.createdAt)),
    db.select({ review: drugInformationReview, reviewerName: reviewer.name }).from(drugInformationReview).innerJoin(reviewer, eq(reviewer.id, drugInformationReview.reviewerUserId))
      .where(and(eq(drugInformationReview.entityType, "DRUG_INTERACTION"), eq(drugInformationReview.entityId, id))).orderBy(desc(drugInformationReview.createdAt)),
  ]);
  res.json({ success: true, revisions: revisions.map(({ revision, actorName }) => ({ ...revision, actorName })), reviews: reviews.map(({ review, reviewerName }) => ({ ...review, reviewerName })) });
});

router.patch("/drug-interactions/:id/review", ...catalogWrite, validate({ params: medicationIdSchema, body: reviewInteractionSchema }), async (req, res) => {
  const actor = await loadKnowledgeActor(res.locals.user!);
  const data = req.body as Infer<typeof reviewInteractionSchema>;
  const id = String(req.params.id);
  const [current] = await db.select({ status: drugInteraction.status, createdByUserId: drugInteraction.createdByUserId, updatedByUserId: drugInteraction.updatedByUserId }).from(drugInteraction).where(eq(drugInteraction.id, id));
  if (!current) return res.status(404).json({ success: false, message: "Interaction introuvable." });
  const refusal = reviewRefusal(actor, current, data.status);
  if (refusal) return res.status(403).json({ success: false, message: refusal });
  if (current.status === data.status) return res.json({ success: true, message: "Statut inchangé." });
  await db.batch([
    db.update(drugInteraction).set({ status: data.status, lastVerifiedAt: new Date(), updatedAt: new Date() }).where(eq(drugInteraction.id, id)),
    db.insert(drugInformationReview).values({ id: randomUUID(), entityType: "DRUG_INTERACTION", entityId: id, previousStatus: current.status, newStatus: data.status, reviewerUserId: actor.userId, note: data.note || null }),
  ]);
  // Une interaction rejetée sort des analyses ; validée ou remise en vigueur, elle y revient : les alertes des patients sont recalculées.
  reanalyze();
  return res.json({ success: true, message: data.status === "VALIDATED" ? "Interaction validée." : data.status === "REJECTED" ? "Interaction rejetée : elle n'est plus utilisée dans les analyses." : "Interaction remise à vérifier." });
});

/** Import CSV (tout ou rien) : vérification d'abord (`dryRun`), puis enregistrement « à vérifier » avec la source indiquée. */
router.post("/drug-interactions/import", ...catalogWrite, validate({ body: importInteractionsSchema }), async (req, res) => {
  const actor = await loadKnowledgeActor(res.locals.user!);
  if (!canEditKnowledge(actor)) return res.status(403).json(forbidden);
  const { sourceId, csv, dryRun } = req.body as Infer<typeof importInteractionsSchema>;
  if (!(await sourceExists(sourceId))) return res.status(400).json({ success: false, message: "Choisissez d'abord la source documentaire dont proviennent ces interactions." });
  const [ingredients, classes, existing] = await Promise.all([
    db.select({ id: activeIngredient.id, name: activeIngredient.normalizedName, synonyms: activeIngredient.synonyms }).from(activeIngredient),
    db.select({ id: therapeuticClass.id, code: therapeuticClass.code, name: therapeuticClass.name }).from(therapeuticClass),
    db.select({ a: drugInteraction.ingredientAId, b: drugInteraction.ingredientBId, c: drugInteraction.classBId }).from(drugInteraction),
  ]);
  const substances = new Map<string, string>();
  for (const item of ingredients) for (const name of [item.name, ...item.synonyms]) substances.set(normalize(name), item.id);
  const classMap = new Map<string, string>();
  for (const item of classes) { classMap.set(normalize(item.name), item.id); if (item.code) classMap.set(normalize(item.code), item.id); }
  const result = mapImportRows(parseCsv(csv), { substances, classes: classMap, existing: new Set(existing.map((row) => importPairKey(row.a, row.b, row.c))) });
  const summary = { valid: result.valid.length, errors: result.errors, duplicates: result.duplicates };
  if (dryRun || result.errors.length || !result.valid.length) {
    return res.status(result.errors.length ? 422 : 200).json({ success: !result.errors.length, dryRun: true, ...summary, message: result.errors.length ? "Le fichier contient des erreurs : rien n'a été enregistré." : `${result.valid.length} interaction(s) prête(s) à importer${result.duplicates.length ? `, ${result.duplicates.length} déjà présente(s) ignorée(s)` : ""}.` });
  }
  await db.insert(drugInteraction).values(result.valid.map((row) => ({
    id: randomUUID(), ingredientAId: row.ingredientBId && row.ingredientBId < row.ingredientAId ? row.ingredientBId : row.ingredientAId,
    ingredientBId: row.ingredientBId && row.ingredientBId < row.ingredientAId ? row.ingredientAId : row.ingredientBId, classBId: row.classBId,
    interactionType: row.interactionType, severity: row.severity, description: row.description, mechanism: row.mechanism, clinicalConsequence: row.clinicalConsequence,
    recommendation: row.recommendation, conditions: row.conditions, sourceId, status: "PENDING_REVIEW", createdByUserId: actor.userId,
  }))).onConflictDoNothing();
  reanalyze();
  return res.status(201).json({ success: true, dryRun: false, ...summary, message: `${result.valid.length} interaction(s) importée(s) « à vérifier » : une autre personne doit les valider.` });
});

/* ---------- Contre-indications et précautions : critères et relecture (P4) ---------- */

router.get("/drug-knowledge/conditions", ...read, async (_req, res) => {
  const [contraindications, precautions] = await Promise.all([
    db.select({ item: contraindication, medicationName: medication.brandName, ingredientName: activeIngredient.normalizedName, sourceName: drugInformationSource.name })
      .from(contraindication).leftJoin(medication, eq(medication.id, contraindication.medicationId)).leftJoin(activeIngredient, eq(activeIngredient.id, contraindication.ingredientId))
      .innerJoin(drugInformationSource, eq(drugInformationSource.id, contraindication.sourceId)),
    db.select({ item: precaution, medicationName: medication.brandName, ingredientName: activeIngredient.normalizedName, sourceName: drugInformationSource.name })
      .from(precaution).leftJoin(medication, eq(medication.id, precaution.medicationId)).leftJoin(activeIngredient, eq(activeIngredient.id, precaution.ingredientId))
      .innerJoin(drugInformationSource, eq(drugInformationSource.id, precaution.sourceId)),
  ]);
  const flat = (rows: typeof contraindications) => rows.map(({ item, ...rest }) => ({ ...item, ...rest }));
  res.json({ success: true, contraindications: flat(contraindications), precautions: flat(precautions as typeof contraindications) });
});

/** Critères structurés d'une contre-indication (âge, sexe, tuberculose active) : modification tracée, retour « à vérifier ». */
router.patch("/drug-knowledge/contraindications/:id/criteria", ...catalogWrite, validate({ params: medicationIdSchema, body: criteriaSchema }), async (req, res) => {
  const actor = await loadKnowledgeActor(res.locals.user!);
  if (!canEditKnowledge(actor)) return res.status(403).json(forbidden);
  const { criteria, reason } = req.body as Infer<typeof criteriaSchema>;
  const id = String(req.params.id);
  const [current] = await db.select({ criteria: contraindication.criteria, status: contraindication.status }).from(contraindication).where(eq(contraindication.id, id)).limit(1);
  if (!current) return res.status(404).json({ success: false, message: "Contre-indication introuvable." });
  const cleaned = criteria && Object.keys(criteria).length ? criteria : null;
  await db.batch([
    db.insert(drugInformationRevision).values({ id: randomUUID(), entityType: "CONTRAINDICATION", entityId: id, changedFields: ["criteria"], previousValues: { criteria: current.criteria ?? null }, newValues: { criteria: cleaned }, reason, actorUserId: actor.userId }),
    db.insert(drugInformationReview).values({ id: randomUUID(), entityType: "CONTRAINDICATION", entityId: id, previousStatus: current.status, newStatus: "PENDING_REVIEW", reviewerUserId: actor.userId, note: `Critères : ${reason}` }),
    db.update(contraindication).set({ criteria: cleaned, status: "PENDING_REVIEW" }).where(eq(contraindication.id, id)),
  ]);
  return res.json({ success: true, message: "Critères enregistrés : la contre-indication repasse « à vérifier »." });
});

/** Relecture d'une contre-indication ou d'une précaution. L'auteur des derniers critères ne peut pas les valider. */
router.patch("/drug-knowledge/:entity/:id/review", ...catalogWrite, validate({ params: knowledgeEntityParams, body: reviewInteractionSchema }), async (req, res) => {
  const actor = await loadKnowledgeActor(res.locals.user!);
  const data = req.body as Infer<typeof reviewInteractionSchema>;
  const id = String(req.params.id);
  const table = req.params.entity === "contraindications" ? contraindication : precaution;
  const entityType = req.params.entity === "contraindications" ? "CONTRAINDICATION" : "PRECAUTION";
  const [current] = await db.select({ status: table.status }).from(table).where(eq(table.id, id)).limit(1);
  if (!current) return res.status(404).json({ success: false, message: "Entrée introuvable." });
  const [lastEdit] = await db.select({ actorUserId: drugInformationRevision.actorUserId }).from(drugInformationRevision)
    .where(and(eq(drugInformationRevision.entityType, entityType), eq(drugInformationRevision.entityId, id))).orderBy(desc(drugInformationRevision.createdAt)).limit(1);
  const refusal = reviewRefusal(actor, { createdByUserId: null, updatedByUserId: lastEdit?.actorUserId ?? null }, data.status);
  if (refusal) return res.status(403).json({ success: false, message: refusal });
  if (current.status === data.status) return res.json({ success: true, message: "Statut inchangé." });
  await db.batch([
    db.update(table).set({ status: data.status, lastVerifiedAt: new Date() }).where(eq(table.id, id)),
    db.insert(drugInformationReview).values({ id: randomUUID(), entityType, entityId: id, previousStatus: current.status, newStatus: data.status, reviewerUserId: actor.userId, note: data.note || null }),
  ]);
  return res.json({ success: true, message: data.status === "VALIDATED" ? "Entrée validée." : data.status === "REJECTED" ? "Entrée rejetée : elle n'est plus utilisée." : "Entrée remise à vérifier." });
});

/* ---------- Référents pharmacovigilance (désignés par le superadmin) ---------- */

router.get("/drug-referents", requireAuthentication, requireRole("superadmin"), async (_req, res) => {
  const rows = await db.select({ doctorId: doctor.id, name: user.name, email: user.email, specialty: doctor.specialty, referent: doctor.drugReferent, etablissement: etablissement.name })
    .from(doctor).innerJoin(user, eq(user.id, doctor.userId)).innerJoin(etablissement, eq(etablissement.id, doctor.etablissementId))
    .where(eq(doctor.status, "active")).orderBy(asc(user.name));
  res.json({ success: true, doctors: rows });
});
router.put("/drug-referents/:id", requireAuthentication, requireRole("superadmin"), validate({ params: medicationIdSchema, body: referentBody }), async (req, res) => {
  const { referent } = req.body as Infer<typeof referentBody>;
  const [updated] = await db.update(doctor).set({ drugReferent: referent }).where(eq(doctor.id, String(req.params.id))).returning({ id: doctor.id });
  if (!updated) return res.status(404).json({ success: false, message: "Médecin introuvable." });
  await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, action: referent ? "GRANT" : "REVOKE", entityType: "DRUG_REFERENT", entityId: updated.id });
  return res.json({ success: true, message: referent ? "Médecin désigné référent pharmacovigilance." : "Désignation retirée." });
});

// Vérification hors patient (catalogue) : même moteur que le contrôle à la prescription, sans allergies ni traitements en cours.
router.post("/drug-safety/check-interactions", ...read, validate({ body: checkInteractionsSchema }), async (req, res) => {
  const { medicationIds } = req.body as Infer<typeof checkInteractionsSchema>;
  const safety = await checkPrescriptionSafety({ patientId: null, medicationIds });
  return res.json({ success: true, safety });
});
export default router;
