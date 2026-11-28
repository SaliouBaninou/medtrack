import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "../db/index.js";
import { alert, alertEvent, patient, scheduledDose } from "../db/schema.js";
import { leavesCare } from "./care-status.rules.js";
import { failureStreak, planAlerts, summarize, type ActiveAlert, type DoseFact, type RuleAlertType } from "./adherence.rules.js";

/**
 * Évaluation des alertes d'observance d'un patient (F21 à F23 v1.1). Réentrante : la relancer ne crée pas de doublon
 * (index unique sur l'alerte active par patient et par règle), elle ne fait qu'aggraver ou lever les alertes existantes.
 */

const DAY = 24 * 60 * 60_000;

/** Prises d'un patient dont l'heure est passée, sur les N derniers jours (hors annulées). */
export const loadDoseFacts = async (patientId: string, days: number, now = new Date()): Promise<DoseFact[]> => {
  const rows = await db.select({ status: scheduledDose.status, scheduledAt: scheduledDose.scheduledAt, localDate: scheduledDose.localDate })
    .from(scheduledDose)
    .where(and(eq(scheduledDose.patientId, patientId), gte(scheduledDose.scheduledAt, new Date(now.getTime() - days * DAY)), lte(scheduledDose.scheduledAt, now), ne(scheduledDose.status, "CANCELLED")))
    .orderBy(asc(scheduledDose.scheduledAt));
  return rows;
};

const RULE_TYPES: RuleAlertType[] = ["CONSECUTIVE_MISSED", "LOW_ADHERENCE"];

export const evaluatePatientAlerts = async (patientId: string, now = new Date()) => {
  const [profile] = await db.select({ etablissementId: patient.etablissementId, anonymizedAt: patient.anonymizedAt, careStatus: patient.careStatus }).from(patient).where(eq(patient.id, patientId)).limit(1);
  // Compte supprimé (anonymisé) : plus aucune alerte n'est créée.
  // Patient sorti du suivi (transfert, arrêt, décès) : plus aucune alerte, ses alertes ouvertes ont été clôturées au changement de statut.
  if (!profile?.etablissementId || profile.anonymizedAt || leavesCare(profile.careStatus)) return { created: 0, escalated: 0, resolved: 0 };

  // La série se lit sur 30 jours ; l'observance sur 7 jours.
  const facts = await loadDoseFacts(patientId, 30, now);
  const weekStart = now.getTime() - 7 * DAY;
  const week = summarize(facts.filter((fact) => fact.scheduledAt.getTime() >= weekStart));
  const streak = failureStreak(facts);

  const active = await db.select({ id: alert.id, type: alert.type, severity: alert.severity }).from(alert)
    .where(and(eq(alert.patientId, patientId), inArray(alert.type, RULE_TYPES), ne(alert.status, "RESOLVED")));
  const plan = planAlerts(week, streak, active as ActiveAlert[]);

  let created = 0;
  for (const desired of plan.create) {
    // Si une autre évaluation a créé la même alerte entre-temps, l'index unique l'ignore et rien n'est journalisé.
    const [row] = await db.insert(alert).values({ patientId, etablissementId: profile.etablissementId, ...desired }).onConflictDoNothing().returning({ id: alert.id });
    if (!row) continue;
    created += 1;
    await db.insert(alertEvent).values({ alertId: row.id, action: "CREATED", note: desired.title });
  }

  const statements: BatchItem<"pg">[] = [];
  for (const { id, to } of plan.escalate) {
    statements.push(db.update(alert).set({ severity: to.severity, title: to.title, message: to.message, data: to.data, status: "OPEN", updatedAt: now }).where(eq(alert.id, id)));
    statements.push(db.insert(alertEvent).values({ alertId: id, action: "ESCALATED", note: to.title }));
  }
  for (const { id, reason } of plan.resolve) {
    statements.push(db.update(alert).set({ status: "RESOLVED", resolvedAt: now, resolutionNote: reason, updatedAt: now }).where(and(eq(alert.id, id), ne(alert.status, "RESOLVED"))));
    statements.push(db.insert(alertEvent).values({ alertId: id, action: "AUTO_RESOLVED", note: reason }));
  }
  if (statements.length) await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
  return { created, escalated: plan.escalate.length, resolved: plan.resolve.length };
};

/** Après une écriture (réponse, job) : une erreur ne doit pas faire échouer l'opération principale. */
export const evaluatePatientAlertsSafely = async (patientIds: Iterable<string>) => {
  for (const patientId of new Set(patientIds)) {
    try {
      await evaluatePatientAlerts(patientId);
    } catch (error) {
      console.error(`Évaluation des alertes impossible pour le patient ${patientId}.`, error);
    }
  }
};

/** Passe périodique : réévalue les patients ayant eu des prises ces 7 derniers jours (la fenêtre d'observance avance). */
export const evaluateRecentPatients = async (now = new Date()) => {
  const rows = await db.selectDistinct({ patientId: scheduledDose.patientId }).from(scheduledDose)
    .where(and(gte(scheduledDose.scheduledAt, new Date(now.getTime() - 7 * DAY)), lte(scheduledDose.scheduledAt, now)));
  await evaluatePatientAlertsSafely(rows.map((row) => row.patientId));
  return rows.length;
};
