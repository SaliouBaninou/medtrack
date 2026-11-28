import { and, desc, eq, inArray, isNull, isNotNull } from "drizzle-orm";
import { db } from "../db/index.js";
import { medication, medicationClass, prescription, prescriptionItem, therapeuticClass, treatmentLineChange, user } from "../db/schema.js";
import type { LineRecord } from "./treatment-line.rules.js";

export * from "./treatment-line.rules.js";

/** Code de la classe de référence des antirétroviraux. */
export const ARV_CLASS_CODE = "ARV";

/** Médicaments (parmi ceux donnés) rattachés à la classe ARV dans la bibliothèque. */
export const arvMedicationIds = async (medicationIds: readonly string[]): Promise<Set<string>> => {
  if (!medicationIds.length) return new Set();
  const rows = await db.selectDistinct({ id: medicationClass.medicationId }).from(medicationClass)
    .innerJoin(therapeuticClass, eq(medicationClass.classId, therapeuticClass.id))
    .where(and(inArray(medicationClass.medicationId, [...new Set(medicationIds)]), eq(therapeuticClass.code, ARV_CLASS_CODE)));
  return new Set(rows.map((row) => row.id));
};

/** Ligne ARV en vigueur : la dernière ligne enregistrée pour le patient (null s'il n'a jamais reçu d'ARV). */
export const currentArvLine = async (patientId: string): Promise<number | null> => {
  const [last] = await db.select({ toLine: treatmentLineChange.toLine }).from(treatmentLineChange)
    .where(eq(treatmentLineChange.patientId, patientId)).orderBy(desc(treatmentLineChange.createdAt)).limit(1);
  return last?.toLine ?? null;
};

export const lineRecordStatement = (record: LineRecord, ids: { patientId: string; etablissementId: string; prescriptionId: string; userId: string }) =>
  db.insert(treatmentLineChange).values({
    patientId: ids.patientId, etablissementId: ids.etablissementId, prescriptionId: ids.prescriptionId,
    fromLine: record.fromLine, toLine: record.toLine, reason: record.reason, note: record.note, decidedByUserId: ids.userId,
  });

/**
 * Traitement ARV d'un patient pour le dossier : ligne en vigueur et ses médicaments (ordonnance ARV active la plus récente),
 * et l'historique des lignes. Médecin et stagiaire ne voient que leur établissement (etablissementFilter).
 */
export const patientLineSummary = async (patientId: string, etablissementFilter: string | null) => {
  const scope = (column: typeof treatmentLineChange.etablissementId | typeof prescription.etablissementId) =>
    etablissementFilter ? eq(column, etablissementFilter) : undefined;
  const history = await db.select({
    id: treatmentLineChange.id, fromLine: treatmentLineChange.fromLine, toLine: treatmentLineChange.toLine, reason: treatmentLineChange.reason,
    note: treatmentLineChange.note, createdAt: treatmentLineChange.createdAt, prescriptionId: treatmentLineChange.prescriptionId, decidedBy: user.name,
  }).from(treatmentLineChange).innerJoin(user, eq(treatmentLineChange.decidedByUserId, user.id))
    .where(and(eq(treatmentLineChange.patientId, patientId), scope(treatmentLineChange.etablissementId)))
    .orderBy(desc(treatmentLineChange.createdAt));

  const [regimen] = await db.select({ id: prescription.id, line: prescription.treatmentLine, startDate: prescription.startDate, status: prescription.status })
    .from(prescription)
    .where(and(eq(prescription.patientId, patientId), isNotNull(prescription.treatmentLine), inArray(prescription.status, ["ACTIVE", "PAUSED"]), scope(prescription.etablissementId)))
    .orderBy(desc(prescription.createdAt)).limit(1);
  const medications = regimen
    ? await db.select({ name: medication.brandName, inn: medication.inn }).from(prescriptionItem)
      .innerJoin(medication, eq(prescriptionItem.medicationId, medication.id))
      .where(and(eq(prescriptionItem.prescriptionId, regimen.id), isNull(prescriptionItem.validTo)))
    : [];
  const latest = history[0] ?? null;
  return {
    current: latest ? {
      line: latest.toLine,
      since: latest.createdAt,
      regimen: regimen ? { prescriptionId: regimen.id, line: regimen.line, status: regimen.status, startDate: regimen.startDate, medications } : null,
    } : null,
    history,
  };
};
