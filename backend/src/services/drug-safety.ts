import { and, eq, inArray, isNull, ne, or, sql, notInArray } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  activeIngredient, contraindication, drugInformationSource, drugInteraction, medication, medicationIngredient,
  patientAllergy, patientOtherIntake, prescription, prescriptionItem,
} from "../db/schema.js";
import { buildSafetyReport, type MedInfo, type SafetyReport } from "./drug-safety.rules.js";
import { intakeKey, intakeLabel } from "./other-intake.rules.js";

export * from "./drug-safety.rules.js";

/** Charge les médicaments avec leurs principes actifs. `activeOnly` écarte les fiches archivées (prescription impossible). */
export const loadMedInfos = async (ids: string[], activeOnly: boolean): Promise<MedInfo[]> => {
  if (ids.length === 0) return [];
  const meds = await db.select({ id: medication.id, name: medication.brandName }).from(medication)
    .where(activeOnly ? and(inArray(medication.id, ids), eq(medication.status, "ACTIVE")) : inArray(medication.id, ids));
  if (meds.length === 0) return [];
  const rows = await db.select({ medicationId: medicationIngredient.medicationId, id: activeIngredient.id, name: activeIngredient.normalizedName, synonyms: activeIngredient.synonyms })
    .from(medicationIngredient).innerJoin(activeIngredient, eq(medicationIngredient.ingredientId, activeIngredient.id))
    .where(inArray(medicationIngredient.medicationId, meds.map((med) => med.id)));
  return meds.map((med) => ({ ...med, ingredients: rows.filter((row) => row.medicationId === med.id).map(({ id, name, synonyms }) => ({ id, name, synonyms })) }));
};

/** Médicaments des lignes en vigueur des ordonnances actives ou en pause du patient. */
/** Exclusion : l'ordonnance en cours de modification, et celle qu'un renouvellement va remplacer. */
export const loadCurrentTreatmentMedicationIds = async (patientId: string, excludePrescriptionId?: string | string[]) => {
  const excluded = (Array.isArray(excludePrescriptionId) ? excludePrescriptionId : [excludePrescriptionId]).filter((id): id is string => Boolean(id));
  const rows = await db.selectDistinct({ medicationId: prescriptionItem.medicationId }).from(prescriptionItem)
    .innerJoin(prescription, eq(prescriptionItem.prescriptionId, prescription.id))
    .where(and(
      eq(prescription.patientId, patientId),
      inArray(prescription.status, ["ACTIVE", "PAUSED"]),
      isNull(prescriptionItem.validTo),
      excluded.length ? notInArray(prescription.id, excluded) : undefined,
    ));
  return rows.map((row) => row.medicationId);
};

/**
 * Ce que le patient prend en plus et n'a pas arrêté, sous forme de « médicaments » d'identifiant `intake:<id>` :
 * substance rattachée, ou principes actifs du médicament pris en automédication. Une saisie non reconnue n'a aucun principe actif.
 */
export const loadActiveIntakeInfos = async (patientId: string): Promise<MedInfo[]> => {
  const intakes = await db.select({ id: patientOtherIntake.id, name: patientOtherIntake.name, category: patientOtherIntake.category, ingredientId: patientOtherIntake.ingredientId, medicationId: patientOtherIntake.medicationId })
    .from(patientOtherIntake).where(and(eq(patientOtherIntake.patientId, patientId), isNull(patientOtherIntake.stoppedOn)));
  if (!intakes.length) return [];
  const ingredientIds = intakes.flatMap((intake) => intake.ingredientId ? [intake.ingredientId] : []);
  const medicationIds = intakes.flatMap((intake) => intake.medicationId ? [intake.medicationId] : []);
  const substances = ingredientIds.length
    ? await db.select({ id: activeIngredient.id, name: activeIngredient.normalizedName, synonyms: activeIngredient.synonyms }).from(activeIngredient).where(inArray(activeIngredient.id, ingredientIds))
    : [];
  const meds = await loadMedInfos(medicationIds, false);
  return intakes.map((intake) => ({
    id: intakeKey(intake.id),
    name: intakeLabel(intake.name, intake.category),
    ingredients: [
      ...substances.filter((substance) => substance.id === intake.ingredientId),
      ...(meds.find((med) => med.id === intake.medicationId)?.ingredients ?? []),
    ],
  }));
};

const sourceColumns = { name: drugInformationSource.name, publisher: drugInformationSource.publisher, reference: drugInformationSource.reference };

/** Interactions documentées (non rejetées) entre les substances données. */
export const loadInteractions = async (ingredientIds: string[]) => {
  if (ingredientIds.length < 2) return [];
  const rows = await db.select({
    id: drugInteraction.id, ingredientAId: drugInteraction.ingredientAId, ingredientBId: drugInteraction.ingredientBId,
    severity: drugInteraction.severity, description: drugInteraction.description, clinicalConsequence: drugInteraction.clinicalConsequence,
    recommendation: drugInteraction.recommendation, status: drugInteraction.status, source: sourceColumns,
  }).from(drugInteraction).leftJoin(drugInformationSource, eq(drugInteraction.sourceId, drugInformationSource.id))
    .where(and(inArray(drugInteraction.ingredientAId, ingredientIds), inArray(drugInteraction.ingredientBId, ingredientIds), ne(drugInteraction.status, "REJECTED")));
  return rows.map((row) => ({ ...row, source: row.source?.name ? row.source : null }));
};

export const loadAllergies = (patientId: string) =>
  db.select({ id: patientAllergy.id, substance: patientAllergy.substance, allergyType: patientAllergy.allergyType, status: patientAllergy.status })
    .from(patientAllergy).where(eq(patientAllergy.patientId, patientId));

export const checkPrescriptionSafety = async (params: { patientId: string | null; medicationIds: string[]; excludePrescriptionId?: string | string[] }): Promise<SafetyReport> => {
  // Les doublons sont conservés : un même médicament deux fois dans l'ordonnance est une alerte.
  const requestedIds = params.medicationIds;
  const uniqueIds = [...new Set(requestedIds)];
  const prescribedInfos = await loadMedInfos(uniqueIds, true);
  const infoById = new Map(prescribedInfos.map((med) => [med.id, med]));
  const prescribed = requestedIds.map((id) => infoById.get(id)).filter((med): med is MedInfo => Boolean(med));
  const unknownMedicationIds = uniqueIds.filter((id) => !infoById.has(id));

  const currentIds = params.patientId ? await loadCurrentTreatmentMedicationIds(params.patientId, params.excludePrescriptionId) : [];
  // Traitements en cours et ce que le patient déclare prendre en plus (plantes, automédication, alcool…).
  const current = [...await loadMedInfos(currentIds, false), ...(params.patientId ? await loadActiveIntakeInfos(params.patientId) : [])];

  const ingredientIds = [...new Set([...prescribed, ...current].flatMap((med) => med.ingredients.map((ing) => ing.id)))];
  const prescribedIngredientIds = [...new Set(prescribed.flatMap((med) => med.ingredients.map((ing) => ing.id)))];

  const interactions = await loadInteractions(ingredientIds);
  const allergies = params.patientId ? await loadAllergies(params.patientId) : [];

  const contraindications = prescribed.length === 0 ? [] : await db.select({
    id: contraindication.id, medicationId: contraindication.medicationId, ingredientId: contraindication.ingredientId,
    category: contraindication.category, description: contraindication.description, status: contraindication.status, source: sourceColumns,
  }).from(contraindication).leftJoin(drugInformationSource, eq(contraindication.sourceId, drugInformationSource.id))
    .where(and(
      ne(contraindication.status, "REJECTED"),
      or(
        inArray(contraindication.medicationId, uniqueIds),
        prescribedIngredientIds.length ? inArray(contraindication.ingredientId, prescribedIngredientIds) : sql`false`,
      ),
    ));

  return buildSafetyReport({
    prescribed, current, unknownMedicationIds,
    interactions,
    allergies,
    contraindications: contraindications.map((row) => ({ ...row, source: row.source?.name ? row.source : null })),
  });
};
