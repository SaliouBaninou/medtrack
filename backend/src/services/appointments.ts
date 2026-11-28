import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { alert, alertEvent, appointment, patient } from "../db/schema.js";
import { leavesCare } from "./care-status.rules.js";
import { missedStreak, planMissedAppointmentAlert } from "./appointment.rules.js";

export * from "./appointment.rules.js";

/** Recalcule l'alerte « rendez-vous manqué » du patient après une clôture (honoré, manqué, ou correction). */
export const evaluateAppointmentAlert = async (patientId: string, now = new Date()) => {
  const [profile] = await db.select({ etablissementId: patient.etablissementId, anonymizedAt: patient.anonymizedAt, careStatus: patient.careStatus }).from(patient).where(eq(patient.id, patientId)).limit(1);
  // Patient sorti du suivi (transfert, arrêt, décès) : plus aucune alerte, ses alertes ouvertes ont été clôturées au changement de statut.
  if (!profile?.etablissementId || profile.anonymizedAt || leavesCare(profile.careStatus)) return { action: "NONE" as const };
  const rows = await db.select({ status: appointment.status, scheduledAt: appointment.scheduledAt }).from(appointment)
    .where(and(eq(appointment.patientId, patientId), inArray(appointment.status, ["COMPLETED", "MISSED"])));
  const [active] = await db.select({ id: alert.id, severity: alert.severity, data: alert.data }).from(alert)
    .where(and(eq(alert.patientId, patientId), eq(alert.type, "MISSED_APPOINTMENT"), ne(alert.status, "RESOLVED"))).limit(1);
  const plan = planMissedAppointmentAlert(missedStreak(rows), Boolean(active));
  if (plan.action === "UPSERT") {
    const values = { severity: plan.severity, title: plan.title, message: plan.message, data: plan.data };
    if (!active) {
      const [row] = await db.insert(alert).values({ patientId, etablissementId: profile.etablissementId, type: "MISSED_APPOINTMENT", ...values }).onConflictDoNothing().returning({ id: alert.id });
      if (row) await db.insert(alertEvent).values({ alertId: row.id, action: "CREATED", note: plan.title });
    } else if ((active.data as { streak?: number } | null)?.streak !== plan.data.streak) {
      // La série a changé (nouveau rendez-vous manqué, ou correction) : l'alerte est mise à jour et rouverte.
      await db.batch([
        db.update(alert).set({ ...values, status: "OPEN", updatedAt: now }).where(eq(alert.id, active.id)),
        db.insert(alertEvent).values({ alertId: active.id, action: active.severity !== plan.severity ? "ESCALATED" : "UPDATED", note: plan.title }),
      ]);
    }
  } else if (plan.action === "RESOLVE" && active) {
    await db.batch([
      db.update(alert).set({ status: "RESOLVED", resolvedAt: now, resolutionNote: plan.reason, updatedAt: now }).where(and(eq(alert.id, active.id), ne(alert.status, "RESOLVED"))),
      db.insert(alertEvent).values({ alertId: active.id, action: "AUTO_RESOLVED", note: plan.reason }),
    ]);
  }
  return plan;
};

export const evaluateAppointmentAlertSafely = async (patientId: string) => {
  try { await evaluateAppointmentAlert(patientId); } catch (error) { console.error(`Alerte rendez-vous non évaluée pour ${patientId}.`, error); }
};

/** Pour le tableau de bord : nombre de rendez-vous à venir / à clôturer / manqués des patients du médecin. */
export const appointmentCountsForPatients = async (patientIds: string[], now = new Date()) => {
  if (!patientIds.length) return { upcoming7: 0, toClose: 0, missed30: 0 };
  const [row] = await db.select({
    upcoming7: sql<number>`count(*) FILTER (WHERE ${appointment.status} = 'SCHEDULED' AND ${appointment.scheduledAt} >= ${now.toISOString()}::timestamptz AND ${appointment.scheduledAt} < ${new Date(now.getTime() + 7 * 86_400_000).toISOString()}::timestamptz)::int`,
    toClose: sql<number>`count(*) FILTER (WHERE ${appointment.status} = 'SCHEDULED' AND ${appointment.scheduledAt} + make_interval(mins => ${appointment.durationMinutes}) < ${now.toISOString()}::timestamptz)::int`,
    missed30: sql<number>`count(*) FILTER (WHERE ${appointment.status} = 'MISSED' AND ${appointment.scheduledAt} >= ${new Date(now.getTime() - 30 * 86_400_000).toISOString()}::timestamptz)::int`,
  }).from(appointment).where(inArray(appointment.patientId, patientIds));
  return row ?? { upcoming7: 0, toClose: 0, missed30: 0 };
};

