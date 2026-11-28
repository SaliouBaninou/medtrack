import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "../db/index.js";
import { patient, prescription, prescriptionItem, scheduledDose } from "../db/schema.js";
import type { Schedule } from "../zod-schema/prescriptions.js";
import { DEFAULT_TIME_ZONE, dosesToCancel, isValidTimeZone, localDateOf, planDoses } from "./dose-schedule.js";
import { keepsTreatment } from "./care-status.rules.js";

/**
 * Prises prévues en base (F08 v1.1). Toutes les opérations sont réentrantes : les rejouer, ou les lancer en même temps
 * depuis une requête et depuis le job, ne crée ni doublon ni retour en arrière.
 */

const CHUNK = 500;
const chunks = <T>(values: T[]) => Array.from({ length: Math.ceil(values.length / CHUNK) }, (_, index) => values.slice(index * CHUNK, (index + 1) * CHUNK));
const runBatch = async (statements: BatchItem<"pg">[]) => {
  if (statements.length) await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
};

export type DoseSyncResult = { prescriptionId: string; upserted: number; cancelled: number };

/**
 * Aligne les prises futures d'une ordonnance sur son état actuel : statut, dates, lignes en vigueur, fuseau du patient.
 * - ordonnance active : crée les prises manquantes de la fenêtre, réactive celles annulées par une pause ;
 * - patient sorti du suivi (transfert, arrêt, décès) : comme une ordonnance en pause, rien n'est prévu ; au retour en suivi actif, les prises reviennent ;
 * - prises futures en attente qui ne correspondent plus (ligne modifiée, pause, arrêt, fin avancée) : CANCELLED.
 * Les prises passées et celles qui ont déjà une réponse ne sont jamais touchées.
 */
export const syncPrescriptionDoses = async (prescriptionId: string, now = new Date()): Promise<DoseSyncResult> => {
  const [row] = await db.select({ prescription, timeZone: patient.timeZone, careStatus: patient.careStatus })
    .from(prescription).innerJoin(patient, eq(prescription.patientId, patient.id))
    .where(eq(prescription.id, prescriptionId)).limit(1);
  if (!row) return { prescriptionId, upserted: 0, cancelled: 0 };
  const current = row.prescription;
  const timeZone = isValidTimeZone(row.timeZone) ? row.timeZone : DEFAULT_TIME_ZONE;

  const items = current.status === "ACTIVE" && keepsTreatment(row.careStatus)
    ? await db.select({ id: prescriptionItem.id, medicationId: prescriptionItem.medicationId, schedule: prescriptionItem.schedule, validFrom: prescriptionItem.validFrom })
      .from(prescriptionItem).where(and(eq(prescriptionItem.prescriptionId, current.id), isNull(prescriptionItem.validTo)))
    : [];
  const desired = planDoses({
    prescription: { startDate: current.startDate, endDate: current.endDate },
    items: items.map((item) => ({ ...item, schedule: item.schedule as Schedule })),
    timeZone,
    now,
  });

  const existing = await db.select({ id: scheduledDose.id, prescriptionItemId: scheduledDose.prescriptionItemId, scheduledAt: scheduledDose.scheduledAt, status: scheduledDose.status })
    .from(scheduledDose).where(and(eq(scheduledDose.prescriptionId, current.id), gt(scheduledDose.scheduledAt, now), eq(scheduledDose.status, "PENDING")));
  const cancel = dosesToCancel(existing, desired, now).map((dose) => dose.id);

  const statements: BatchItem<"pg">[] = [];
  for (const ids of chunks(cancel)) {
    // La condition sur le statut protège une réponse arrivée entre la lecture et l'écriture.
    statements.push(db.update(scheduledDose).set({ status: "CANCELLED", statusChangedAt: now, updatedAt: now })
      .where(and(inArray(scheduledDose.id, ids), eq(scheduledDose.status, "PENDING"))));
  }
  for (const part of chunks(desired)) {
    statements.push(db.insert(scheduledDose).values(part.map((dose) => ({
      id: randomUUID(), patientId: current.patientId, etablissementId: current.etablissementId, prescriptionId: current.id, ...dose,
    }))).onConflictDoUpdate({
      target: [scheduledDose.prescriptionItemId, scheduledDose.scheduledAt],
      // Une prise annulée par une pause redevient attendue à la reprise ; sinon seul le délai de réponse peut changer.
      set: {
        status: sql`'PENDING'::dose_status`,
        responseDeadlineAt: sql`excluded.response_deadline_at`,
        statusChangedAt: sql`CASE WHEN ${scheduledDose.status} = 'CANCELLED' THEN ${now.toISOString()}::timestamptz ELSE ${scheduledDose.statusChangedAt} END`,
        updatedAt: now,
      },
      setWhere: sql`${scheduledDose.status} = 'CANCELLED' OR (${scheduledDose.status} = 'PENDING' AND ${scheduledDose.responseDeadlineAt} <> excluded.response_deadline_at)`,
    }));
  }
  await runBatch(statements);
  return { prescriptionId, upserted: desired.length, cancelled: cancel.length };
};

/** Appelé après une écriture sur une ordonnance : un échec ne doit pas faire échouer la requête, le job rattrapera. */
export const syncPrescriptionDosesSafely = async (prescriptionId: string) => {
  try {
    return await syncPrescriptionDoses(prescriptionId);
  } catch (error) {
    console.error(`Synchronisation des prises impossible pour l'ordonnance ${prescriptionId}.`, error);
    return null;
  }
};

/** Prises sans réponse à la fin de leur fenêtre de réponse → MISSED (job serveur). Renvoie aussi les patients concernés. */
export const markMissedDoses = async (now = new Date()) => {
  const rows = await db.update(scheduledDose).set({ status: "MISSED", statusChangedAt: now, updatedAt: now })
    .where(and(eq(scheduledDose.status, "PENDING"), lt(scheduledDose.responseDeadlineAt, now)))
    .returning({ id: scheduledDose.id, patientId: scheduledDose.patientId });
  return { missed: rows.length, patientIds: [...new Set(rows.map((row) => row.patientId))] };
};

/** Ordonnances actives dont la date de fin est passée dans le fuseau du patient → COMPLETED. */
export const completeEndedPrescriptions = async (now = new Date()) => {
  const candidates = await db.select({ id: prescription.id, endDate: prescription.endDate, timeZone: patient.timeZone })
    .from(prescription).innerJoin(patient, eq(prescription.patientId, patient.id))
    .where(and(eq(prescription.status, "ACTIVE"), sql`${prescription.endDate} IS NOT NULL`, lt(prescription.endDate, sql`(CURRENT_DATE + 1)`)));
  const ended = candidates.filter((row) => row.endDate! < localDateOf(now, isValidTimeZone(row.timeZone) ? row.timeZone : DEFAULT_TIME_ZONE)).map((row) => row.id);
  if (ended.length) {
    await db.update(prescription).set({ status: "COMPLETED", statusReason: "Date de fin atteinte.", updatedAt: now })
      .where(and(inArray(prescription.id, ended), eq(prescription.status, "ACTIVE")));
  }
  return ended.length;
};

/**
 * Passe complète du job : clôt les ordonnances échues, complète la fenêtre de 14 jours des ordonnances actives
 * et rattrape les annulations qui auraient échoué (ordonnances non actives ayant encore des prises futures en attente).
 */
export const syncAllDoses = async (now = new Date()) => {
  const completed = await completeEndedPrescriptions(now);
  const active = await db.select({ id: prescription.id }).from(prescription).where(eq(prescription.status, "ACTIVE"));
  const stale = await db.selectDistinct({ id: scheduledDose.prescriptionId }).from(scheduledDose)
    .innerJoin(prescription, eq(scheduledDose.prescriptionId, prescription.id))
    .where(and(eq(scheduledDose.status, "PENDING"), gt(scheduledDose.scheduledAt, now), sql`${prescription.status} <> 'ACTIVE'`));
  const ids = [...new Set([...active, ...stale].map((row) => row.id))];
  let cancelled = 0;
  let failures = 0;
  for (const id of ids) {
    try {
      cancelled += (await syncPrescriptionDoses(id, now)).cancelled;
    } catch (error) {
      failures += 1;
      console.error(`Synchronisation des prises impossible pour l'ordonnance ${id}.`, error);
    }
  }
  return { prescriptions: ids.length, completed, cancelled, failures };
};
