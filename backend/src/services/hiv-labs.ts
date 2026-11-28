import { and, asc, eq, inArray, isNotNull, isNull, min, ne } from "drizzle-orm";
import { db } from "../db/index.js";
import { alert, alertEvent, hivLabResult, patient, prescription } from "../db/schema.js";
import { leavesCare } from "./care-status.rules.js";
import { addMonths, desiredLabAlerts, planLabAlert, summarizeLabs, type LabRow } from "./hiv-labs.rules.js";

export * from "./hiv-labs.rules.js";

const labColumns = { type: hivLabResult.type, value: hivLabResult.value, belowDetection: hivLabResult.belowDetection, sampledOn: hivLabResult.sampledOn };

/** Début du traitement ARV par patient : date de début de sa première ordonnance ARV (antidatée pour un patient déjà traité). */
export const arvStartDates = async (patientIds: string[]) => {
  if (!patientIds.length) return new Map<string, string>();
  const rows = await db.select({ patientId: prescription.patientId, first: min(prescription.startDate) })
    .from(prescription).where(and(inArray(prescription.patientId, patientIds), isNotNull(prescription.treatmentLine))).groupBy(prescription.patientId);
  return new Map(rows.filter((row) => row.first).map((row) => [row.patientId, String(row.first)]));
};

export const loadLabRows = async (patientIds: string[]): Promise<(LabRow & { patientId: string })[]> => {
  if (!patientIds.length) return [];
  return db.select({ patientId: hivLabResult.patientId, ...labColumns }).from(hivLabResult)
    // Un résultat retiré (saisi par erreur) ne compte plus.
    .where(and(inArray(hivLabResult.patientId, patientIds), isNull(hivLabResult.retractedAt))).orderBy(asc(hivLabResult.sampledOn));
};

export const today = () => new Date().toISOString().slice(0, 10);

/** Résumé virologique de plusieurs patients (tableau de bord). */
export const virologyByPatient = async (patientIds: string[], now = today()) => {
  const [rows, starts] = await Promise.all([loadLabRows(patientIds), arvStartDates(patientIds)]);
  const yearAgo = addMonths(now, -12);
  return new Map(patientIds.map((id) => {
    const own = rows.filter((row) => row.patientId === id);
    const summary = summarizeLabs(own, starts.get(id) ?? null, now);
    return [id, { onArv: starts.has(id), summary, recentViralLoad: Boolean(summary.viralLoad.latest && summary.viralLoad.latest.sampledOn >= yearAgo) }];
  }));
};

const RESOLUTION = { VIROLOGICAL: "Charge virale revenue sous 1000 copies/mL.", LOW_CD4: "CD4 remontés au-dessus de 200/µL." } as const;

/** Crée, met à jour ou lève les alertes « charge virale » et « CD4 bas » du patient, après la saisie d'un résultat. */
export const evaluateLabAlerts = async (patientId: string, now = new Date()) => {
  const [profile] = await db.select({ etablissementId: patient.etablissementId, anonymizedAt: patient.anonymizedAt, careStatus: patient.careStatus }).from(patient).where(eq(patient.id, patientId)).limit(1);
  // Patient sorti du suivi (transfert, arrêt, décès) : plus aucune alerte, ses alertes ouvertes ont été clôturées au changement de statut.
  if (!profile?.etablissementId || profile.anonymizedAt || leavesCare(profile.careStatus)) return [];
  const desired = desiredLabAlerts(await loadLabRows([patientId]));
  const plans = [];
  for (const type of ["VIROLOGICAL", "LOW_CD4"] as const) {
    const [active] = await db.select({ id: alert.id, status: alert.status, severity: alert.severity, data: alert.data }).from(alert)
      .where(and(eq(alert.patientId, patientId), eq(alert.type, type), ne(alert.status, "RESOLVED"))).limit(1);
    const plan = planLabAlert(desired[type], active ? { ...active, status: active.status as "OPEN" | "ACKNOWLEDGED" } : null, RESOLUTION[type]);
    plans.push(plan);
    if (plan.action === "CREATE") {
      const [row] = await db.insert(alert).values({ patientId, etablissementId: profile.etablissementId, ...plan.alert }).onConflictDoNothing().returning({ id: alert.id });
      if (row) await db.insert(alertEvent).values({ alertId: row.id, action: "CREATED", note: plan.alert.title });
    } else if (plan.action === "UPDATE") {
      await db.batch([
        db.update(alert).set({ severity: plan.alert.severity, title: plan.alert.title, message: plan.alert.message, data: plan.alert.data, ...(plan.reopen ? { status: "OPEN" as const } : {}), updatedAt: now }).where(eq(alert.id, plan.id)),
        db.insert(alertEvent).values({ alertId: plan.id, action: plan.reopen ? "REOPENED" : "UPDATED", note: plan.alert.title }),
      ]);
    } else if (plan.action === "RESOLVE") {
      await db.batch([
        db.update(alert).set({ status: "RESOLVED", resolvedAt: now, resolutionNote: plan.reason, updatedAt: now }).where(and(eq(alert.id, plan.id), ne(alert.status, "RESOLVED"))),
        db.insert(alertEvent).values({ alertId: plan.id, action: "AUTO_RESOLVED", note: plan.reason }),
      ]);
    }
  }
  return plans;
};
