import { createHash } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  alert, appointment, hivClinicalStage, hivDiagnosis, hivLabResult, medication, opportunisticInfection, patient, patientAllergy,
  patientOtherIntake, prescription, prescriptionItem, sideEffectReport, user,
} from "../db/schema.js";
import { summarize } from "./adherence.rules.js";
import { loadDoseFacts } from "./alerts.js";
import { buildSafetyContext, buildSummaryContext, identifierLeaks, jsonValues, keepKnownExplanations, type SafetyAnswer, type ScheduleFact, type SummaryAnswer, type SummaryFacts } from "./ai-context.rules.js";
import { aiJson } from "./ai-provider.js";
import type { SafetyReport } from "./drug-safety.rules.js";
import { arvStartDates, summarizeLabs } from "./hiv-labs.js";
import { currentArvLine } from "./treatment-lines.js";

/** Assistant explicatif (P5) : lecture seule. Aucune fonction de ce fichier n'écrit dans le dossier du patient. */

const today = () => new Date().toISOString().slice(0, 10);

const RULES = `Règles impératives :
- Tu aides une équipe soignante qui suit des personnes vivant avec le VIH. Tu expliques, tu ne décides pas.
- Appuie-toi UNIQUEMENT sur les données JSON fournies. N'invente aucune valeur, aucun antécédent, aucune interaction.
- Si une information manque, dis-le (« donnée absente ») au lieu de la supposer.
- Ne propose jamais de dose, de posologie, d'arrêt, d'ajout ni de changement de traitement : c'est la décision du médecin.
- Les données sont pseudonymisées : ne cherche pas à identifier la personne.
- Réponds en français clair, en phrases courtes, et UNIQUEMENT par un objet JSON conforme au format demandé.`;

const SUMMARY_SYSTEM = `${RULES}

Tâche : résumer le dossier pour préparer une consultation.
Format : {"sections":[{"title":"...","points":["..."]}],"missingData":["..."]}
Sections attendues, dans cet ordre, en omettant celles sans donnée : « Situation », « Traitement et observance », « Biologie », « Infections et allergies », « Points à aborder en consultation ».
« Points à aborder » reprend des faits du dossier (alerte ouverte, examen en retard, effet indésirable déclaré…), sans recommandation thérapeutique.
missingData liste les données importantes absentes (ex. : charge virale jamais mesurée).`;

const SAFETY_SYSTEM = `${RULES}

Tâche : expliquer chaque constat du contrôle de sécurité d'une ordonnance, établi par le moteur de règles de MedTrack à partir de sa base documentaire.
Format : {"explanations":[{"key":"<cle du constat>","explanation":"...","toCheck":["..."]}]}
- Une entrée par constat, avec exactement la même « cle ». N'ajoute aucun constat.
- explanation : ce que signifie le constat et pourquoi il compte, en t'appuyant sur sa description et sa source.
- Si statutRelecture vaut PENDING_REVIEW, précise que l'information n'a pas encore été validée par un référent.
- toCheck : 1 à 3 éléments que le médecin peut vérifier (antécédents, examens, information au patient), sans proposer de dose ni de changement de traitement.`;

const summarySchema: z.ZodType<SummaryAnswer> = z.object({
  sections: z.array(z.object({ title: z.string().trim().min(1).max(120), points: z.array(z.string().trim().min(1).max(600)).max(12) })).min(1).max(8),
  missingData: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
});
const safetySchema: z.ZodType<SafetyAnswer> = z.object({
  explanations: z.array(z.object({ key: z.string().min(1), explanation: z.string().trim().min(1).max(1500), toCheck: z.array(z.string().trim().min(1).max(400)).max(5).default([]) })).max(40),
});

/** Données identifiantes du patient, utilisées seulement pour vérifier qu'elles ne partent pas vers l'assistant. */
const loadIdentifiers = async (patientId: string) => {
  const [row] = await db.select({
    name: user.name, email: user.email, code: patient.code, fileNumber: patient.fileNumber, phone: patient.phone,
    residence: patient.residence, placeOfBirth: patient.placeOfBirth, dateOfBirth: patient.dateOfBirth, gender: patient.gender,
  }).from(patient).innerJoin(user, eq(patient.userId, user.id)).where(eq(patient.id, patientId)).limit(1);
  return row ?? null;
};

export class AiPrivacyError extends Error {}

const guardedPayload = (context: unknown, identity: NonNullable<Awaited<ReturnType<typeof loadIdentifiers>>>) => {
  const payload = JSON.stringify(context);
  const leaks = identifierLeaks(jsonValues(context), [identity.name, identity.email, identity.code, identity.fileNumber, identity.phone, identity.residence, identity.placeOfBirth, identity.dateOfBirth]);
  if (leaks.length) throw new AiPrivacyError("Une donnée identifiante du patient figure dans les données à transmettre : envoi annulé.");
  return { payload, digest: createHash("sha256").update(payload).digest("hex") };
};

export const loadSummaryFacts = async (patientId: string, now = today()): Promise<SummaryFacts | null> => {
  const [profile] = await db.select({ dateOfBirth: patient.dateOfBirth, gender: patient.gender, careStatus: patient.careStatus, careStatusSince: patient.careStatusSince })
    .from(patient).where(eq(patient.id, patientId)).limit(1);
  if (!profile) return null;
  const since90 = new Date(Date.now() - 90 * 86_400_000);
  const nowDate = new Date();
  const [diagnosis, stage, arvLine, treatments, doses, labs, arvStart, infections, allergies, openAlerts, sideEffects, nextAppointment, lastAppointment, otherIntakes] = await Promise.all([
    db.select({ status: hivDiagnosis.status, hivType: hivDiagnosis.hivType, diagnosedOn: hivDiagnosis.diagnosedOn, careEntryOn: hivDiagnosis.careEntryOn })
      .from(hivDiagnosis).where(eq(hivDiagnosis.patientId, patientId)).orderBy(desc(hivDiagnosis.createdAt)).limit(1),
    db.select({ stage: hivClinicalStage.stage, assessedOn: hivClinicalStage.assessedOn }).from(hivClinicalStage)
      .where(and(eq(hivClinicalStage.patientId, patientId), isNull(hivClinicalStage.retractedAt))).orderBy(desc(hivClinicalStage.assessedOn)).limit(1),
    currentArvLine(patientId),
    db.select({ medication: medication.brandName, inn: medication.inn, doseQuantity: prescriptionItem.doseQuantity, doseUnit: prescriptionItem.doseUnit, schedule: prescriptionItem.schedule, prescriptionStatus: prescription.status, startDate: prescription.startDate })
      .from(prescription).innerJoin(prescriptionItem, eq(prescriptionItem.prescriptionId, prescription.id)).innerJoin(medication, eq(prescriptionItem.medicationId, medication.id))
      .where(and(eq(prescription.patientId, patientId), isNotNull(prescription.validatedAt), inArray(prescription.status, ["ACTIVE", "PAUSED"]), isNull(prescriptionItem.validTo))),
    loadDoseFacts(patientId, 30),
    db.select({ type: hivLabResult.type, value: hivLabResult.value, belowDetection: hivLabResult.belowDetection, sampledOn: hivLabResult.sampledOn })
      .from(hivLabResult).where(and(eq(hivLabResult.patientId, patientId), isNull(hivLabResult.retractedAt))).orderBy(desc(hivLabResult.sampledOn)),
    arvStartDates([patientId]),
    db.select({ condition: opportunisticInfection.condition, certainty: opportunisticInfection.certainty, status: opportunisticInfection.status, diagnosedOn: opportunisticInfection.diagnosedOn })
      .from(opportunisticInfection).where(and(eq(opportunisticInfection.patientId, patientId), isNull(opportunisticInfection.retractedAt), ne(opportunisticInfection.status, "RULED_OUT"))),
    db.select({ allergyType: patientAllergy.allergyType, substance: patientAllergy.substance, severity: patientAllergy.severity, status: patientAllergy.status })
      .from(patientAllergy).where(and(eq(patientAllergy.patientId, patientId), ne(patientAllergy.status, "REFUTED"))),
    db.select({ type: alert.type, severity: alert.severity, createdAt: alert.createdAt }).from(alert)
      .where(and(eq(alert.patientId, patientId), inArray(alert.status, ["OPEN", "ACKNOWLEDGED"]))).orderBy(desc(alert.createdAt)).limit(10),
    db.select({ severity: sideEffectReport.severity, status: sideEffectReport.status, medication: medication.brandName, reportedOn: sideEffectReport.createdAt })
      .from(sideEffectReport).leftJoin(medication, eq(sideEffectReport.medicationId, medication.id))
      .where(and(eq(sideEffectReport.patientId, patientId), gte(sideEffectReport.createdAt, since90))).orderBy(desc(sideEffectReport.createdAt)).limit(10),
    db.select({ type: appointment.type, scheduledAt: appointment.scheduledAt }).from(appointment)
      .where(and(eq(appointment.patientId, patientId), eq(appointment.status, "SCHEDULED"), gte(appointment.scheduledAt, nowDate))).orderBy(asc(appointment.scheduledAt)).limit(1),
    db.select({ type: appointment.type, status: appointment.status, scheduledAt: appointment.scheduledAt }).from(appointment)
      .where(and(eq(appointment.patientId, patientId), lt(appointment.scheduledAt, nowDate))).orderBy(desc(appointment.scheduledAt)).limit(1),
    db.select({ category: patientOtherIntake.category, name: patientOtherIntake.name }).from(patientOtherIntake)
      .where(and(eq(patientOtherIntake.patientId, patientId), isNull(patientOtherIntake.stoppedOn))),
  ]);
  const labSummary = summarizeLabs(labs, arvStart.get(patientId) ?? null, now);
  const iso = (value: Date) => value.toISOString();
  return {
    ...profile,
    diagnosis: diagnosis[0] ?? null,
    whoStage: stage[0] ?? null,
    arvLine,
    treatments: treatments.map((row) => ({ ...row, schedule: row.schedule as ScheduleFact })),
    adherence30d: summarize(doses),
    labs,
    labSummary: {
      viralLoadStatus: labSummary.viralLoad.status, failureSuspected: labSummary.viralLoad.failureSuspected,
      nextViralLoadDueOn: labSummary.viralLoad.nextDueOn, viralLoadOverdue: labSummary.viralLoad.overdue, cd4Status: labSummary.cd4.status,
    },
    infections,
    allergies,
    openAlerts: openAlerts.map((row) => ({ ...row, createdAt: iso(row.createdAt) })),
    sideEffects: sideEffects.map((row) => ({ ...row, reportedOn: iso(row.reportedOn) })),
    nextAppointment: nextAppointment[0] ? { ...nextAppointment[0], scheduledAt: iso(nextAppointment[0].scheduledAt) } : null,
    lastAppointment: lastAppointment[0] ? { ...lastAppointment[0], scheduledAt: iso(lastAppointment[0].scheduledAt) } : null,
    otherIntakes,
  };
};

export type AiResult<T> = { answer: T; model: string; generatedAt: string; digest: string };

export const summarizeRecord = async (patientId: string): Promise<AiResult<SummaryAnswer> | null> => {
  const [facts, identity] = await Promise.all([loadSummaryFacts(patientId), loadIdentifiers(patientId)]);
  if (!facts || !identity) return null;
  const { payload, digest } = guardedPayload(buildSummaryContext(facts, today()), identity);
  const { answer, model } = await aiJson(SUMMARY_SYSTEM, `Dossier pseudonymisé :\n${payload}`, summarySchema);
  return { answer, model, generatedAt: new Date().toISOString(), digest };
};

export const explainSafety = async (patientId: string, report: SafetyReport): Promise<AiResult<SafetyAnswer> | null> => {
  const identity = await loadIdentifiers(patientId);
  if (!identity) return null;
  const { payload, digest } = guardedPayload(buildSafetyContext(report, identity, today()), identity);
  const { answer, model } = await aiJson(SAFETY_SYSTEM, `Contrôle de sécurité :\n${payload}`, safetySchema);
  return { answer: keepKnownExplanations(answer, report), model, generatedAt: new Date().toISOString(), digest };
};
