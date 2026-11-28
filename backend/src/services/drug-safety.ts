import { and, eq, inArray, isNull, ne, or, sql, notInArray } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  activeIngredient, contraindication, drugInformationSource, drugInteraction, medication, medicationClass, medicationIngredient,
  opportunisticInfection, patient, patientAllergy, patientOtherIntake, precaution, prescription, prescriptionItem, therapeuticClass,
} from "../db/schema.js";
import { buildSafetyReport, type ContraindicationCriteria, type MedInfo, type PatientContext, type SafetyReport } from "./drug-safety.rules.js";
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
  const classes = await db.select({ medicationId: medicationClass.medicationId, classId: medicationClass.classId }).from(medicationClass)
    .where(inArray(medicationClass.medicationId, meds.map((med) => med.id)));
  return meds.map((med) => ({
    ...med,
    ingredients: rows.filter((row) => row.medicationId === med.id).map(({ id, name, synonyms }) => ({ id, name, synonyms })),
    classIds: classes.filter((row) => row.medicationId === med.id).map((row) => row.classId),
  }));
};

const yearsBetween = (dateOfBirth: string, now: Date) => {
  const birth = new Date(`${dateOfBirth}T00:00:00Z`);
  let years = now.getUTCFullYear() - birth.getUTCFullYear();
  if (now.getUTCMonth() < birth.getUTCMonth() || (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate())) years--;
  return years;
};

/** Ce que l'on sait du patient pour confronter les contre-indications : âge, sexe, tuberculose active (infections opportunistes). */
export const loadPatientContext = async (patientId: string, now = new Date()): Promise<PatientContext | null> => {
  const [row] = await db.select({ dateOfBirth: patient.dateOfBirth, gender: patient.gender, anonymizedAt: patient.anonymizedAt }).from(patient).where(eq(patient.id, patientId)).limit(1);
  if (!row) return null;
  const [tb] = await db.select({ id: opportunisticInfection.id }).from(opportunisticInfection).where(and(
    eq(opportunisticInfection.patientId, patientId), isNull(opportunisticInfection.retractedAt), eq(opportunisticInfection.status, "ACTIVE"),
    inArray(opportunisticInfection.condition, ["TUBERCULOSIS_PULMONARY", "TUBERCULOSIS_EXTRAPULMONARY"]),
  )).limit(1);
  const gender = row.gender.trim().toLowerCase();
  return {
    // Compte anonymisé : la date de naissance est ramenée au 1er janvier, l'âge reste approximatif mais exploitable.
    age: row.dateOfBirth ? yearsBetween(row.dateOfBirth, now) : null,
    sex: gender.startsWith("f") ? "F" : gender.startsWith("m") || gender.startsWith("h") ? "M" : null,
    activeTuberculosis: Boolean(tb),
  };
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

/** Interactions documentées (non rejetées) entre les substances données, et entre une substance et une classe présente. */
export const loadInteractions = async (ingredientIds: string[], classIds: string[] = []) => {
  if (!ingredientIds.length) return [];
  const pairs = ingredientIds.length >= 2 ? and(inArray(drugInteraction.ingredientAId, ingredientIds), inArray(drugInteraction.ingredientBId, ingredientIds)) : undefined;
  const byClass = classIds.length ? and(inArray(drugInteraction.ingredientAId, ingredientIds), inArray(drugInteraction.classBId, classIds)) : undefined;
  if (!pairs && !byClass) return [];
  const rows = await db.select({
    id: drugInteraction.id, ingredientAId: drugInteraction.ingredientAId, ingredientBId: drugInteraction.ingredientBId, classBId: drugInteraction.classBId, classBName: therapeuticClass.name,
    severity: drugInteraction.severity, description: drugInteraction.description, clinicalConsequence: drugInteraction.clinicalConsequence,
    recommendation: drugInteraction.recommendation, status: drugInteraction.status, source: sourceColumns,
  }).from(drugInteraction).leftJoin(drugInformationSource, eq(drugInteraction.sourceId, drugInformationSource.id))
    .leftJoin(therapeuticClass, eq(drugInteraction.classBId, therapeuticClass.id))
    .where(and(or(pairs, byClass), ne(drugInteraction.status, "REJECTED")));
  return rows.map((row) => ({ ...row, source: row.source?.name ? row.source : null }));
};

const classIdsOf = (meds: MedInfo[]) => [...new Set(meds.flatMap((med) => med.classIds ?? []))];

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

  const interactions = await loadInteractions(ingredientIds, classIdsOf([...prescribed, ...current]));
  const allergies = params.patientId ? await loadAllergies(params.patientId) : [];
  const patientContext = params.patientId ? await loadPatientContext(params.patientId) : null;
  const precautions = prescribed.length === 0 ? [] : await db.select({
    id: precaution.id, medicationId: precaution.medicationId, ingredientId: precaution.ingredientId,
    category: precaution.category, description: precaution.description, status: precaution.status, source: sourceColumns,
  }).from(precaution).leftJoin(drugInformationSource, eq(precaution.sourceId, drugInformationSource.id))
    .where(and(ne(precaution.status, "REJECTED"), or(inArray(precaution.medicationId, uniqueIds), prescribedIngredientIds.length ? inArray(precaution.ingredientId, prescribedIngredientIds) : sql`false`)));

  const contraindications = prescribed.length === 0 ? [] : await db.select({
    id: contraindication.id, medicationId: contraindication.medicationId, ingredientId: contraindication.ingredientId,
    category: contraindication.category, description: contraindication.description, status: contraindication.status, criteria: contraindication.criteria, source: sourceColumns,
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
    contraindications: contraindications.map((row) => ({ ...row, criteria: row.criteria as ContraindicationCriteria | null, source: row.source?.name ? row.source : null })),
    precautions: precautions.map((row) => ({ ...row, source: row.source?.name ? row.source : null })),
    patient: patientContext,
  });
};
