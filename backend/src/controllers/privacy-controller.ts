import type { Request, Response } from "express";
import { aliasedTable, and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  appointment, hivClinicalStage, hivDiagnosis, hivDiagnosticTest, opportunisticInfection, patientCareStatusEvent, account as account_, alert, alertEvent, auditLog, consultation, doseEvent, doseEventReason, hospitalAdmin, medicalHistory, medicalRecord, medication, patient, patientAllergy,
  patientAssignment, patientConsent, patientDiagnosis, prescription, prescriptionItem, scheduledDose, session, sideEffectReport, patientOtherIntake, hivLabResult, user, verification, vitalSign,
} from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { actorOf, auditStatement, recordAudit } from "../services/audit.js";
import { CONSENT_TEXTS, CONSENT_VERSION, consentState, decideConsentChange, type ConsentRow } from "../services/consent.rules.js";
import {
  DELETION_CONFIRMATION, STOP_REASON, STOPPABLE_PRESCRIPTION_STATUSES, anonymizedPatientValues, anonymizedUserValues,
} from "../services/account-deletion.rules.js";
import type { AuditListInput, ConsentChoiceInput, DeleteAccountInput } from "../zod-schema/privacy.js";

type Locals = Partial<AuthenticatedLocals> & { validatedQuery?: Record<string, unknown> };
const fail = (res: Response, message: string, error: unknown) => {
  console.error(message, error);
  return res.status(500).json({ success: false, message });
};
const missingProfile = { success: false, code: "PATIENT_PROFILE_MISSING", message: "Aucun profil patient n'est associé à ce compte." };

const myPatient = async (userId: string) =>
  (await db.select({ id: patient.id, etablissementId: patient.etablissementId }).from(patient).where(eq(patient.userId, userId)).limit(1))[0];

export const loadConsentRows = (patientId: string): Promise<ConsentRow[]> =>
  db.select({ type: patientConsent.type, action: patientConsent.action, textVersion: patientConsent.textVersion, createdAt: patientConsent.createdAt })
    .from(patientConsent).where(eq(patientConsent.patientId, patientId)).orderBy(asc(patientConsent.createdAt));

/**
 * Enregistre les choix de consentement (lignes jamais modifiées) et leur trace d'audit, en un seul lot.
 * Renvoie l'erreur métier, ou rien quand tout est enregistré.
 */
export const applyConsentChoice = async (
  target: { id: string; etablissementId: string | null },
  actor: { id: string; role?: string | null },
  choice: { version: string; care?: boolean | undefined; research?: boolean | undefined; aiAssist?: boolean | undefined },
) => {
  const rows = await loadConsentRows(target.id);
  const decision = decideConsentChange(rows, { CARE: choice.care, RESEARCH: choice.research, AI_ASSIST: choice.aiAssist }, choice.version);
  if (!decision.ok) return decision;
  if (!decision.changes.length) return decision;
  const now = new Date();
  const statements = decision.changes.flatMap((change, index) => [
    // Horodatage strictement croissant : l'ordre des lignes d'un même envoi reste lisible.
    db.insert(patientConsent).values({ patientId: target.id, type: change.type, action: change.action, textVersion: choice.version, actorUserId: actor.id, createdAt: new Date(now.getTime() + index) }),
    auditStatement({
      ...actorOf(actor), patientId: target.id, etablissementId: target.etablissementId,
      action: `CONSENT_${change.action}`, entityType: "CONSENT", entityId: change.type, metadata: { version: choice.version },
    }),
  ]);
  await db.batch(statements as [typeof statements[number], ...typeof statements]);
  return decision;
};

/* ---------- Consentement (F39) ---------- */

/** Texte en vigueur, affiché avant l'acceptation (inscription, mise à jour du texte). */
export const getConsentTexts = (_req: Request, res: Response) =>
  res.json({ success: true, version: CONSENT_VERSION, texts: CONSENT_TEXTS });

export const getMyConsents = async (_req: Request, res: Response<unknown, Locals>) => {
  try {
    const profile = await myPatient(res.locals.user!.id);
    if (!profile) return res.status(404).json(missingProfile);
    const rows = await loadConsentRows(profile.id);
    return res.json({
      success: true, version: CONSENT_VERSION, texts: CONSENT_TEXTS, ...consentState(rows),
      history: rows.slice().reverse().map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    });
  } catch (error) {
    return fail(res, "Impossible de charger vos consentements.", error);
  }
};

export const updateMyConsents = async (req: Request<{}, {}, ConsentChoiceInput>, res: Response<unknown, Locals>) => {
  try {
    const profile = await myPatient(res.locals.user!.id);
    if (!profile) return res.status(404).json(missingProfile);
    const result = await applyConsentChoice(profile, res.locals.user!, req.body);
    if (!result.ok) {
      return res.status(409).json(result.code === "CONSENT_VERSION_OUTDATED"
        ? { success: false, code: result.code, message: "Le texte de consentement a changé. Relisez-le puis validez à nouveau.", version: CONSENT_VERSION }
        : { success: false, code: result.code, message: "Le consentement au suivi médical est nécessaire pour utiliser MedTrack. Pour le retirer, demandez la suppression de votre compte à votre médecin." });
    }
    const state = consentState(await loadConsentRows(profile.id));
    return res.json({ success: true, message: result.changes.length ? "Vos choix sont enregistrés." : "Aucun changement.", version: CONSENT_VERSION, ...state });
  } catch (error) {
    return fail(res, "Impossible d’enregistrer vos choix.", error);
  }
};

/* ---------- Export des données (F39) ---------- */

/** Toutes les données du patient connecté, en JSON : profil, consentements, dossier, ordonnances, prises, effets déclarés. */
export const exportMyData = async (_req: Request, res: Response<unknown, Locals>) => {
  try {
    const account = res.locals.user!;
    const [profile] = await db.select().from(patient).where(eq(patient.userId, account.id)).limit(1);
    if (!profile) return res.status(404).json(missingProfile);
    const id = profile.id;
    const [consents, record, histories, allergies, consultations, diagnoses, vitals, prescriptions, doses, events, sideEffects, otherIntakes, hivLabs] = await Promise.all([
      loadConsentRows(id),
      db.select({ recordNumber: medicalRecord.recordNumber, status: medicalRecord.status, createdAt: medicalRecord.createdAt }).from(medicalRecord).where(eq(medicalRecord.patientId, id)),
      db.select({ type: medicalHistory.type, description: medicalHistory.description, startedAt: medicalHistory.startedAt, endedAt: medicalHistory.endedAt, status: medicalHistory.status, notes: medicalHistory.notes, createdAt: medicalHistory.createdAt }).from(medicalHistory).where(eq(medicalHistory.patientId, id)).orderBy(desc(medicalHistory.createdAt)),
      db.select({ allergyType: patientAllergy.allergyType, substance: patientAllergy.substance, manifestations: patientAllergy.manifestations, severity: patientAllergy.severity, status: patientAllergy.status, discoveredAt: patientAllergy.discoveredAt, createdAt: patientAllergy.createdAt }).from(patientAllergy).where(eq(patientAllergy.patientId, id)).orderBy(desc(patientAllergy.createdAt)),
      db.select({ occurredAt: consultation.occurredAt, reason: consultation.reason, conclusion: consultation.conclusion, recommendations: consultation.recommendations }).from(consultation).where(eq(consultation.patientId, id)).orderBy(desc(consultation.occurredAt)),
      db.select({ name: patientDiagnosis.name, code: patientDiagnosis.code, status: patientDiagnosis.status, certainty: patientDiagnosis.certainty, diagnosedAt: patientDiagnosis.diagnosedAt }).from(patientDiagnosis).where(eq(patientDiagnosis.patientId, id)).orderBy(desc(patientDiagnosis.createdAt)),
      db.select({ measurementType: vitalSign.measurementType, value: vitalSign.value, unit: vitalSign.unit, measuredAt: vitalSign.measuredAt }).from(vitalSign).where(eq(vitalSign.patientId, id)).orderBy(desc(vitalSign.measuredAt)),
      db.select({ id: prescription.id, number: prescription.number, validatedAt: prescription.validatedAt, status: prescription.status, startDate: prescription.startDate, endDate: prescription.endDate, createdAt: prescription.createdAt, medication: medication.brandName, inn: medication.inn, doseQuantity: prescriptionItem.doseQuantity, doseUnit: prescriptionItem.doseUnit, schedule: prescriptionItem.schedule, instructions: prescriptionItem.instructions, version: prescriptionItem.version, validFrom: prescriptionItem.validFrom, validTo: prescriptionItem.validTo })
        .from(prescription).innerJoin(prescriptionItem, eq(prescriptionItem.prescriptionId, prescription.id)).innerJoin(medication, eq(prescriptionItem.medicationId, medication.id))
        // Ordonnances validées seulement : un brouillon (même abandonné) n'a jamais été prescrit au patient.
        .where(and(eq(prescription.patientId, id), isNotNull(prescription.validatedAt))).orderBy(desc(prescription.createdAt), asc(prescriptionItem.validFrom)),
      db.select({ id: scheduledDose.id, scheduledAt: scheduledDose.scheduledAt, status: scheduledDose.status, respondedAt: scheduledDose.respondedAt, delayMinutes: scheduledDose.delayMinutes, medication: medication.brandName })
        .from(scheduledDose).innerJoin(medication, eq(scheduledDose.medicationId, medication.id))
        .where(eq(scheduledDose.patientId, id)).orderBy(asc(scheduledDose.scheduledAt)),
      db.select({ id: doseEvent.id, doseId: doseEvent.scheduledDoseId, type: doseEvent.type, deviceTime: doseEvent.deviceTime, receivedAt: doseEvent.receivedAt }).from(doseEvent).where(eq(doseEvent.patientId, id)).orderBy(asc(doseEvent.deviceTime)),
      db.select({ description: sideEffectReport.description, severity: sideEffectReport.severity, startedOn: sideEffectReport.startedOn, status: sideEffectReport.status, doctorNote: sideEffectReport.doctorNote, reviewedAt: sideEffectReport.reviewedAt, createdAt: sideEffectReport.createdAt, medication: medication.brandName })
        .from(sideEffectReport).leftJoin(medication, eq(sideEffectReport.medicationId, medication.id)).where(eq(sideEffectReport.patientId, id)).orderBy(desc(sideEffectReport.createdAt)),
      db.select({ category: patientOtherIntake.category, name: patientOtherIntake.name, frequency: patientOtherIntake.frequency, details: patientOtherIntake.details, startedOn: patientOtherIntake.startedOn, stoppedOn: patientOtherIntake.stoppedOn, createdAt: patientOtherIntake.createdAt })
        .from(patientOtherIntake).where(eq(patientOtherIntake.patientId, id)).orderBy(desc(patientOtherIntake.createdAt)),
      db.select({ type: hivLabResult.type, value: hivLabResult.value, belowDetection: hivLabResult.belowDetection, detectionLimit: hivLabResult.detectionLimit, sampledOn: hivLabResult.sampledOn, laboratory: hivLabResult.laboratory, retractedAt: hivLabResult.retractedAt, retractionReason: hivLabResult.retractionReason })
        .from(hivLabResult).where(eq(hivLabResult.patientId, id)).orderBy(desc(hivLabResult.sampledOn)),
    ]);
    // Diagnostic VIH (P2.5) : fiche(s), tests et stades OMS non retirés ; infections opportunistes (P2.6) non retirées.
    const [hivDiagnoses, hivTests, hivStages, infections, careStatusHistory, appointments] = await Promise.all([
      db.select({ status: hivDiagnosis.status, hivType: hivDiagnosis.hivType, diagnosedOn: hivDiagnosis.diagnosedOn, confirmedOn: hivDiagnosis.confirmedOn, careEntryOn: hivDiagnosis.careEntryOn, transmissionMode: hivDiagnosis.transmissionMode }).from(hivDiagnosis).where(eq(hivDiagnosis.patientId, id)),
      db.select({ testType: hivDiagnosticTest.testType, testName: hivDiagnosticTest.testName, result: hivDiagnosticTest.result, performedOn: hivDiagnosticTest.performedOn, laboratory: hivDiagnosticTest.laboratory }).from(hivDiagnosticTest).where(and(eq(hivDiagnosticTest.patientId, id), isNull(hivDiagnosticTest.retractedAt))).orderBy(asc(hivDiagnosticTest.performedOn)),
      db.select({ stage: hivClinicalStage.stage, assessedOn: hivClinicalStage.assessedOn }).from(hivClinicalStage).where(and(eq(hivClinicalStage.patientId, id), isNull(hivClinicalStage.retractedAt))).orderBy(asc(hivClinicalStage.assessedOn)),
      db.select({ condition: opportunisticInfection.condition, otherName: opportunisticInfection.otherName, certainty: opportunisticInfection.certainty, status: opportunisticInfection.status, site: opportunisticInfection.site, onsetOn: opportunisticInfection.onsetOn, diagnosedOn: opportunisticInfection.diagnosedOn, endedOn: opportunisticInfection.endedOn, treatment: opportunisticInfection.treatment, treatmentStartedOn: opportunisticInfection.treatmentStartedOn, treatmentEndedOn: opportunisticInfection.treatmentEndedOn })
        .from(opportunisticInfection).where(and(eq(opportunisticInfection.patientId, id), isNull(opportunisticInfection.retractedAt))).orderBy(asc(opportunisticInfection.diagnosedOn)),
      db.select({ previousStatus: patientCareStatusEvent.previousStatus, status: patientCareStatusEvent.status, effectiveOn: patientCareStatusEvent.effectiveOn, reason: patientCareStatusEvent.reason, details: patientCareStatusEvent.details, correction: patientCareStatusEvent.correction, recordedAt: patientCareStatusEvent.createdAt })
        .from(patientCareStatusEvent).where(eq(patientCareStatusEvent.patientId, id)).orderBy(asc(patientCareStatusEvent.createdAt)),
      // Rendez-vous (droit d'accès) : type, date, lieu, statut ; le motif interne et le nom du soignant sont repris tels quels.
      db.select({ type: appointment.type, scheduledAt: appointment.scheduledAt, durationMinutes: appointment.durationMinutes, location: appointment.location, reason: appointment.reason, status: appointment.status, statusNote: appointment.statusNote, professional: user.name })
        .from(appointment).innerJoin(user, eq(appointment.professionalUserId, user.id)).where(eq(appointment.patientId, id)).orderBy(asc(appointment.scheduledAt)),
    ]);
    const reasons = events.length
      ? await db.select({ eventId: doseEventReason.doseEventId, code: doseEventReason.code, detail: doseEventReason.detail }).from(doseEventReason).where(inArray(doseEventReason.doseEventId, events.map((event) => event.id)))
      : [];
    const eventsByDose = new Map<string, unknown[]>();
    for (const event of events) {
      const list = eventsByDose.get(event.doseId) ?? [];
      list.push({ type: event.type, deviceTime: event.deviceTime, receivedAt: event.receivedAt, reasons: reasons.filter((reason) => reason.eventId === event.id).map(({ code, detail }) => ({ code, detail })) });
      eventsByDose.set(event.doseId, list);
    }
    const { id: _id, userId: _userId, etablissementId: _etablissementId, doctorId: _doctorId, ...personal } = profile;
    const generatedAt = new Date();
    await recordAudit({ ...actorOf(account), patientId: id, etablissementId: profile.etablissementId, action: "EXPORT", entityType: "PATIENT_DATA", entityId: id, metadata: { doses: doses.length } });
    res.setHeader("Content-Disposition", `attachment; filename="medtrack-mes-donnees-${generatedAt.toISOString().slice(0, 10)}.json"`);
    return res.json({
      format: "medtrack-export", formatVersion: 1, generatedAt: generatedAt.toISOString(),
      account: { name: account.name, email: account.email, createdAt: account.createdAt },
      profile: personal,
      consents: { ...consentState(consents), history: consents },
      medicalRecord: { record: record[0] ?? null, histories, allergies, consultations, diagnoses, vitalSigns: vitals },
      hivDiagnosis: { diagnoses: hivDiagnoses, tests: hivTests, clinicalStages: hivStages },
      opportunisticInfections: infections,
      careStatusHistory,
      appointments,
      prescriptions,
      doses: doses.map(({ id: doseId, ...dose }) => ({ ...dose, events: eventsByDose.get(doseId) ?? [] })),
      sideEffects,
      otherIntakes,
      hivLabs,
    });
  } catch (error) {
    return fail(res, "Impossible de préparer l’export de vos données.", error);
  }
};

/* ---------- Journal d'audit (F32) ---------- */

/** Journal de l'établissement pour son administrateur ; tout le journal pour le superadmin. Les refus peuvent être filtrés. */
export const listAuditLogs = async (_req: Request, res: Response<unknown, Locals>) => {
  try {
    const query = res.locals.validatedQuery as AuditListInput;
    const roles = String(res.locals.user!.role ?? "").split(",").map((role) => role.trim());
    const filters: (SQL | undefined)[] = [];
    if (!roles.includes("superadmin")) {
      const [admin] = await db.select({ etablissementId: hospitalAdmin.etablissementId }).from(hospitalAdmin).where(eq(hospitalAdmin.userId, res.locals.user!.id)).limit(1);
      if (!admin) return res.status(403).json({ success: false, message: "Aucun établissement n'est rattaché à votre compte administrateur." });
      filters.push(eq(auditLog.etablissementId, admin.etablissementId));
    }
    if (query.outcome) filters.push(eq(auditLog.outcome, query.outcome));
    if (query.action) filters.push(eq(auditLog.action, query.action));
    if (query.patientId) filters.push(eq(auditLog.patientId, query.patientId));
    const where = and(...filters);
    const patientUser = aliasedTable(user, "patient_user");
    const [rows, [total]] = await Promise.all([
      db.select({
        id: auditLog.id, action: auditLog.action, entityType: auditLog.entityType, entityId: auditLog.entityId, outcome: auditLog.outcome, reason: auditLog.reason,
        ip: auditLog.ip, metadata: auditLog.metadata, createdAt: auditLog.createdAt, actorRole: auditLog.actorRole,
        actorName: user.name, actorEmail: user.email, patientId: auditLog.patientId, patientName: patientUser.name,
      }).from(auditLog)
        .leftJoin(user, eq(auditLog.actorUserId, user.id))
        .leftJoin(patient, eq(auditLog.patientId, patient.id))
        .leftJoin(patientUser, eq(patient.userId, patientUser.id))
        .where(where).orderBy(desc(auditLog.createdAt)).limit(query.limit).offset((query.page - 1) * query.limit),
      db.select({ value: count() }).from(auditLog).where(where),
    ]);
    return res.json({ success: true, logs: rows, total: total?.value ?? 0, page: query.page, limit: query.limit });
  } catch (error) {
    return fail(res, "Impossible de charger le journal d’audit.", error);
  }
};

/* ---------- Suppression du compte (anonymisation) ---------- */

/**
 * Le patient supprime son compte. Tout se fait en une transaction :
 * ordonnances arrêtées et prises en attente annulées (plus de rappels), alertes closes, affectations terminées,
 * précisions libres des non-prises effacées, profil et compte anonymisés, sessions, mots de passe et codes supprimés.
 * Les données de santé restent pour l'établissement (obligations légales) et les études, sans identité.
 */
export const deleteMyAccount = async (req: Request<{}, {}, DeleteAccountInput>, res: Response<unknown, Locals>) => {
  try {
    const account = res.locals.user!;
    if (req.body.confirmation.trim().toUpperCase() !== DELETION_CONFIRMATION) {
      return res.status(400).json({ success: false, code: "CONFIRMATION_REQUIRED", message: `Saisissez ${DELETION_CONFIRMATION} pour confirmer.` });
    }
    const [profile] = await db.select().from(patient).where(eq(patient.userId, account.id)).limit(1);
    if (!profile) return res.status(404).json(missingProfile);
    if (profile.anonymizedAt) return res.status(409).json({ success: false, code: "ACCOUNT_ALREADY_DELETED", message: "Ce compte est déjà supprimé." });

    const now = new Date();
    const openAlerts = await db.select({ id: alert.id }).from(alert).where(and(eq(alert.patientId, profile.id), ne(alert.status, "RESOLVED")));
    const statements = [
      auditStatement({
        ...actorOf(account), patientId: profile.id, etablissementId: profile.etablissementId, action: "ACCOUNT_DELETED", entityType: "PATIENT",
        entityId: profile.id, metadata: { openAlerts: openAlerts.length },
      }),
      db.update(prescription).set({ status: "CANCELLED", statusReason: STOP_REASON, updatedAt: now })
        .where(and(eq(prescription.patientId, profile.id), inArray(prescription.status, [...STOPPABLE_PRESCRIPTION_STATUSES]))),
      db.update(scheduledDose).set({ status: "CANCELLED", statusChangedAt: now, updatedAt: now })
        .where(and(eq(scheduledDose.patientId, profile.id), eq(scheduledDose.status, "PENDING"))),
      ...(openAlerts.length ? [
        db.update(alert).set({ status: "RESOLVED", resolvedAt: now, resolutionNote: STOP_REASON, updatedAt: now }).where(inArray(alert.id, openAlerts.map((row) => row.id))),
        db.insert(alertEvent).values(openAlerts.map((row) => ({ alertId: row.id, action: "AUTO_RESOLVED", note: STOP_REASON }))),
      ] : []),
      db.update(patientAssignment).set({ endedAt: now, endedByUserId: account.id }).where(and(eq(patientAssignment.patientId, profile.id), isNull(patientAssignment.endedAt))),
      // Précisions libres saisies avec un motif de non-prise : le motif (code) reste, le texte du patient est effacé.
      db.update(doseEventReason).set({ detail: null })
        .where(inArray(doseEventReason.doseEventId, db.select({ id: doseEvent.id }).from(doseEvent).where(eq(doseEvent.patientId, profile.id)))),
      // Ce que le patient prenait en plus : la catégorie reste pour les statistiques, ses précisions libres sont effacées.
      db.update(patientOtherIntake).set({ details: null, stoppedOn: sql`COALESCE(${patientOtherIntake.stoppedOn}, CURRENT_DATE)`, updatedAt: now }).where(eq(patientOtherIntake.patientId, profile.id)),
      db.update(patient).set(anonymizedPatientValues(profile, now)).where(eq(patient.id, profile.id)),
      db.update(user).set(anonymizedUserValues(account.id, now)).where(eq(user.id, account.id)),
      db.delete(session).where(eq(session.userId, account.id)),
      db.delete(account_).where(eq(account_.userId, account.id)),
      db.delete(verification).where(ilike(verification.identifier, `%${account.email.replace(/[%_\\]/g, "\\$&")}%`)),
    ];
    await db.batch(statements as [typeof statements[number], ...typeof statements]);
    return res.json({ success: true, message: "Votre compte est supprimé. Vos données de santé sont conservées sans votre identité." });
  } catch (error) {
    return fail(res, "La suppression du compte n’a pas abouti. Réessayez.", error);
  }
};
