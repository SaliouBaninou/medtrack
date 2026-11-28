import { and, eq, inArray, max } from "drizzle-orm";
import { db } from "../db/index.js";
import { appointment, consultation, doseEvent, patientCareStatusEvent } from "../db/schema.js";
import { ltfuSuggestion, type CareStatus } from "./care-status.rules.js";

const toDate = (value: Date | string | null | undefined) => (value ? new Date(value) : null);
const latest = (...values: (Date | null)[]) => values.reduce<Date | null>((best, value) => (value && (!best || value > best) ? value : best), null);

/**
 * Suggestion « perdu de vue » pour une liste de patients (5 requêtes groupées, quel que soit le nombre de patients).
 * Contact = rendez-vous honoré, consultation, réponse à une prise depuis l'application, changement de statut.
 */
export const ltfuSuggestionsFor = async (patients: { id: string; careStatus: CareStatus }[], now = new Date()) => {
  const ids = patients.filter((item) => item.careStatus === "ACTIVE").map((item) => item.id);
  const result = new Map<string, { missedAt: string; days: number }>();
  if (!ids.length) return result;
  const byStatus = (status: "MISSED" | "COMPLETED") => db.select({ patientId: appointment.patientId, at: max(appointment.scheduledAt) }).from(appointment)
    .where(and(inArray(appointment.patientId, ids), eq(appointment.status, status))).groupBy(appointment.patientId);
  const [missed, completed, consultations, doses, statusEvents] = await Promise.all([
    byStatus("MISSED"),
    byStatus("COMPLETED"),
    db.select({ patientId: consultation.patientId, at: max(consultation.occurredAt) }).from(consultation).where(inArray(consultation.patientId, ids)).groupBy(consultation.patientId),
    db.select({ patientId: doseEvent.patientId, at: max(doseEvent.receivedAt) }).from(doseEvent).where(inArray(doseEvent.patientId, ids)).groupBy(doseEvent.patientId),
    db.select({ patientId: patientCareStatusEvent.patientId, at: max(patientCareStatusEvent.createdAt) }).from(patientCareStatusEvent).where(inArray(patientCareStatusEvent.patientId, ids)).groupBy(patientCareStatusEvent.patientId),
  ]);
  const index = (rows: { patientId: string; at: Date | string | null }[]) => new Map(rows.map((row) => [row.patientId, toDate(row.at)]));
  const [missedBy, completedBy, consultedBy, dosedBy, statusBy] = [missed, completed, consultations, doses, statusEvents].map(index);
  for (const id of ids) {
    const suggestion = ltfuSuggestion({
      careStatus: "ACTIVE",
      lastMissedAt: missedBy!.get(id) ?? null,
      lastContactAt: latest(completedBy!.get(id) ?? null, consultedBy!.get(id) ?? null, dosedBy!.get(id) ?? null, statusBy!.get(id) ?? null),
    }, now);
    if (suggestion) result.set(id, suggestion);
  }
  return result;
};
