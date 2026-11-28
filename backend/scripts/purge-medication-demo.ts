import "dotenv/config";
import { and, eq, inArray, like, or, sql } from "drizzle-orm";
import { db } from "../src/db/index.js";
import {
  activeIngredient, adverseEffect, contraindication, drugInformationEvidence, drugInformationReview, drugInformationRevision, drugInformationSource,
  drugInteraction, medication, medicationClass, medicationIngredient, patientOtherIntake, precaution, prescription, prescriptionItem, scheduledDose, sideEffectReport,
} from "../src/db/schema.js";
import { syncPrescriptionDoses } from "../src/services/dose-generation.js";
import { reevaluateAllIntakeAlerts } from "../src/services/other-intakes.js";

/**
 * Retire le catalogue fictif de démonstration (scripts/seed-medication-demo.ts) avant la mise en production (P4).
 * Par défaut, simple inventaire : rien n'est modifié. `npm run purge:medication-demo -- --apply` pour exécuter.
 *
 * - Interactions fictives : supprimées (avec leur historique de relecture).
 * - Ordonnances (brouillon, en cours, en pause) contenant un médicament fictif : arrêtées avec un motif, prises futures annulées.
 * - Médicaments fictifs : supprimés s'ils n'ont jamais servi ; sinon archivés (l'historique des ordonnances et des prises est conservé).
 * - Substances et source fictives : supprimées si plus rien ne les utilise, sinon la source est marquée rejetée.
 */

const apply = process.argv.includes("--apply");
const REASON = "Médicament de démonstration retiré du catalogue avant la mise en production.";

const demoSources = await db.select({ id: drugInformationSource.id, name: drugInformationSource.name }).from(drugInformationSource).where(eq(drugInformationSource.documentType, "TEST_FIXTURE"));
const demoMeds = await db.select({ id: medication.id, name: medication.brandName }).from(medication).where(like(medication.externalCode, "DEMO-ONLY-%"));
const demoIngredients = await db.select({ id: activeIngredient.id }).from(activeIngredient).where(like(activeIngredient.normalizedName, "demo-fictif-substance-%"));
const sourceIds = demoSources.map((row) => row.id);
const medIds = demoMeds.map((row) => row.id);
const ingredientIds = demoIngredients.map((row) => row.id);

if (!sourceIds.length && !medIds.length && !ingredientIds.length) {
  console.log("Aucune donnée de démonstration : rien à faire.");
  process.exit(0);
}

const interactions = await db.select({ id: drugInteraction.id }).from(drugInteraction).where(or(
  sourceIds.length ? inArray(drugInteraction.sourceId, sourceIds) : sql`false`,
  ingredientIds.length ? inArray(drugInteraction.ingredientAId, ingredientIds) : sql`false`,
  ingredientIds.length ? inArray(drugInteraction.ingredientBId, ingredientIds) : sql`false`,
));
const prescriptions = medIds.length
  ? await db.selectDistinct({ id: prescription.id, status: prescription.status }).from(prescription).innerJoin(prescriptionItem, eq(prescriptionItem.prescriptionId, prescription.id))
    .where(and(inArray(prescriptionItem.medicationId, medIds), inArray(prescription.status, ["DRAFT", "ACTIVE", "PAUSED"])))
  : [];
const used = async (table: typeof prescriptionItem | typeof scheduledDose | typeof patientOtherIntake | typeof sideEffectReport) =>
  medIds.length ? (await db.selectDistinct({ id: table.medicationId }).from(table).where(inArray(table.medicationId, medIds))).map((row) => row.id).filter((id): id is string => Boolean(id)) : [];
const usedMedIds = new Set([...await used(prescriptionItem), ...await used(scheduledDose), ...await used(patientOtherIntake), ...await used(sideEffectReport)]);
const toArchive = medIds.filter((id) => usedMedIds.has(id));
const toDelete = medIds.filter((id) => !usedMedIds.has(id));

console.log({
  mode: apply ? "EXÉCUTION" : "INVENTAIRE (ajoutez --apply pour exécuter)",
  sources: demoSources.map((row) => row.name),
  interactionsToDelete: interactions.length,
  prescriptionsToStop: prescriptions.length,
  medicationsToDelete: toDelete.length,
  medicationsToArchive: toArchive.length,
  demoIngredients: ingredientIds.length,
});
if (!apply) process.exit(0);

const interactionIds = interactions.map((row) => row.id);
if (interactionIds.length) {
  await db.batch([
    db.delete(drugInformationReview).where(and(eq(drugInformationReview.entityType, "DRUG_INTERACTION"), inArray(drugInformationReview.entityId, interactionIds))),
    db.delete(drugInformationRevision).where(and(eq(drugInformationRevision.entityType, "DRUG_INTERACTION"), inArray(drugInformationRevision.entityId, interactionIds))),
    db.delete(drugInformationEvidence).where(and(eq(drugInformationEvidence.entityType, "DRUG_INTERACTION"), inArray(drugInformationEvidence.entityId, interactionIds))),
    db.delete(drugInteraction).where(inArray(drugInteraction.id, interactionIds)),
  ]);
}
const now = new Date();
for (const row of prescriptions) {
  await db.update(prescription).set({ status: "CANCELLED", statusReason: REASON, updatedAt: now }).where(eq(prescription.id, row.id));
  await syncPrescriptionDoses(row.id);
}
if (toArchive.length) await db.update(medication).set({ status: "ARCHIVED", archivedAt: now, updatedAt: now }).where(inArray(medication.id, toArchive));
if (toDelete.length) {
  await db.batch([
    db.delete(adverseEffect).where(inArray(adverseEffect.medicationId, toDelete)),
    db.delete(contraindication).where(inArray(contraindication.medicationId, toDelete)),
    db.delete(precaution).where(inArray(precaution.medicationId, toDelete)),
    db.delete(medicationIngredient).where(inArray(medicationIngredient.medicationId, toDelete)),
    db.delete(medicationClass).where(inArray(medicationClass.medicationId, toDelete)),
    db.delete(drugInformationEvidence).where(and(eq(drugInformationEvidence.entityType, "MEDICATION"), inArray(drugInformationEvidence.entityId, toDelete))),
    db.delete(medication).where(inArray(medication.id, toDelete)),
  ]);
}
// Substances fictives encore liées à un médicament archivé ou à une prise déclarée : conservées.
const stillUsedIngredients = new Set([
  ...(ingredientIds.length ? await db.selectDistinct({ id: medicationIngredient.ingredientId }).from(medicationIngredient).where(inArray(medicationIngredient.ingredientId, ingredientIds)) : []),
  ...(ingredientIds.length ? await db.selectDistinct({ id: patientOtherIntake.ingredientId }).from(patientOtherIntake).where(inArray(patientOtherIntake.ingredientId, ingredientIds)) : []),
].map((row) => row.id).filter(Boolean));
const ingredientsToDelete = ingredientIds.filter((id) => !stillUsedIngredients.has(id));
if (ingredientsToDelete.length) await db.delete(activeIngredient).where(inArray(activeIngredient.id, ingredientsToDelete));
for (const id of sourceIds) {
  try { await db.delete(drugInformationSource).where(eq(drugInformationSource.id, id)); }
  catch { await db.update(drugInformationSource).set({ status: "REJECTED", updatedAt: now }).where(eq(drugInformationSource.id, id)); }
}
await reevaluateAllIntakeAlerts();
console.log("Catalogue de démonstration retiré.", { ingredientsDeleted: ingredientsToDelete.length, ingredientsKept: stillUsedIngredients.size });
