import { Router } from "express";
import { and, desc, eq, isNull, sql, inArray, isNotNull } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { infer as Infer } from "zod";
import { randomUUID } from "node:crypto";
import { db } from "../db/index.js";
import { appointment, consultation, doctor, hivClinicalStage, hivDiagnosis, hivDiagnosticTest, hivLabResult, medicalHistory, medicalRecord, medicalRecordRevision, opportunisticInfection, patient, patientAllergy, patientCareStatusEvent, patientDiagnosis, prescription, user, vitalSign } from "../db/schema.js";
import type { BatchItem } from "drizzle-orm/batch";
import { auditStatement } from "../services/audit.js";
import { diffEntry, toColumnValues } from "../services/record-revision.rules.js";
import { loadPatientAccess } from "../services/patient-access.js";
import { recordAudit } from "../services/audit.js";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { evaluateInteractionAlertSafely } from "../services/other-intakes.js";
import { createAllergySchema, createConsultationSchema, createDiagnosisSchema, createHistorySchema, createVitalSignSchema, entryParams, patientIdParam, updateAllergySchema, updateConsultationSchema, updateDiagnosisSchema, updateHistorySchema, updateVitalSignSchema } from "../zod-schema/medical-records.js";

const router = Router();
type ScopedTable = { patientId: PgColumn; etablissementId: PgColumn };
const notFound = { success: false, message: "Dossier patient introuvable ou non autorisé." };

// Médecin et stagiaire ne voient que ce qui a été produit dans leur établissement ; le patient voit tout son dossier (etablissementFilter = null).
const recordScope = (table: ScopedTable, patientId: string, etablissementFilter: string | null) =>
  etablissementFilter ? and(eq(table.patientId, patientId), eq(table.etablissementId, etablissementFilter)) : eq(table.patientId, patientId);

async function writeAudit(access: { patientId: string; etablissementId: string | null }, actorUserId: string, action: string, entityType: string, entityId?: string) {
  await recordAudit({ actorUserId, patientId: access.patientId, etablissementId: access.etablissementId, action, entityType, entityId: entityId ?? null });
}
function getActor(res: import("express").Response<unknown, Partial<AuthenticatedLocals>>) { return res.locals.user?.id; }

router.get("/patients/:patientId/medical-record", requireAuthentication, requireRole("medecin", "stagiaire", "psychologue", "patient"), validate({ params: patientIdParam }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    const { etablissementFilter } = access;
    const [identity] = await db.select({ patient, user: { id: user.id, name: user.name, email: user.email, image: user.image } }).from(patient).innerJoin(user, eq(patient.userId, user.id)).where(eq(patient.id, access.patientId));
    const [record] = await db.select().from(medicalRecord).where(eq(medicalRecord.patientId, access.patientId));
    const histories = await db.select().from(medicalHistory).where(recordScope(medicalHistory, access.patientId, etablissementFilter)).orderBy(desc(medicalHistory.createdAt));
    const allergies = await db.select().from(patientAllergy).where(recordScope(patientAllergy, access.patientId, etablissementFilter)).orderBy(desc(patientAllergy.createdAt));
    const consultations = await db.select({ consultation, doctorName: user.name, diagnosis: { id: patientDiagnosis.id, name: patientDiagnosis.name, certainty: patientDiagnosis.certainty } }).from(consultation).innerJoin(doctor, eq(consultation.doctorId, doctor.id)).innerJoin(user, eq(doctor.userId, user.id)).leftJoin(patientDiagnosis, eq(consultation.diagnosisId, patientDiagnosis.id)).where(recordScope(consultation, access.patientId, etablissementFilter)).orderBy(desc(consultation.occurredAt));
    const diagnoses = await db.select().from(patientDiagnosis).where(recordScope(patientDiagnosis, access.patientId, etablissementFilter)).orderBy(desc(patientDiagnosis.createdAt));
    const measurements = await db.select().from(vitalSign).where(recordScope(vitalSign, access.patientId, etablissementFilter)).orderBy(desc(vitalSign.measuredAt));
    // Nombre de corrections par entrée : l'interface signale une entrée corrigée et propose son historique.
    const revisionRows = await db.select({ entityId: medicalRecordRevision.entityId, count: sql<number>`count(*)::int` }).from(medicalRecordRevision)
      .where(recordScope(medicalRecordRevision, access.patientId, etablissementFilter)).groupBy(medicalRecordRevision.entityId);
    const revisionCounts = Object.fromEntries(revisionRows.map((row) => [row.entityId, row.count]));
    await writeAudit(access, getActor(res)!, "READ", "MEDICAL_RECORD", record?.id);
    return res.json({ success: true, patient: identity, record: record ?? null, histories, allergies, consultations, diagnoses, vitalSigns: measurements, revisionCounts });
  } catch (error) {
    console.error("Medical record read failed");
    return res.status(500).json({ success: false, message: "Impossible de charger le dossier médical." });
  }
});

router.post("/patients/:patientId/medical-record", requireAuthentication, requireRole("medecin"), validate({ params: patientIdParam }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const [existing] = await db.select().from(medicalRecord).where(eq(medicalRecord.patientId, access.patientId));
    if (existing) return res.status(200).json({ success: true, record: existing });
    const id = randomUUID();
    const [record] = await db.insert(medicalRecord).values({ id, patientId: access.patientId, etablissementId: access.etablissementId, recordNumber: `MR-${id.slice(0, 8).toUpperCase()}`, createdByUserId: getActor(res)! }).returning();
    await writeAudit(access, getActor(res)!, "CREATE", "MEDICAL_RECORD", id);
    return res.status(201).json({ success: true, record });
  } catch (error) {
    console.error("Medical record creation failed");
    return res.status(500).json({ success: false, message: "Impossible de créer le dossier médical." });
  }
});

router.post("/patients/:patientId/medical-history", requireAuthentication, requireRole("medecin"), validate({ params: patientIdParam, body: createHistorySchema }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const data = req.body as Infer<typeof createHistorySchema>;
    const [item] = await db.insert(medicalHistory).values({ id: randomUUID(), patientId: access.patientId, etablissementId: access.etablissementId, type: data.type, description: data.description, startedAt: data.startedAt ?? null, endedAt: data.endedAt ?? null, status: data.status, notes: data.notes ?? null, createdByUserId: getActor(res)! }).returning();
    await writeAudit(access, getActor(res)!, "CREATE", "MEDICAL_HISTORY", item!.id);
    return res.status(201).json({ success: true, item });
  } catch (error) { console.error("Medical history creation failed"); return res.status(500).json({ success: false, message: "Impossible d'enregistrer cet antécédent." }); }
});
router.post("/patients/:patientId/allergies", requireAuthentication, requireRole("medecin", "patient"), validate({ params: patientIdParam, body: createAllergySchema }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor"]);
    if (!access.allowed || access.as === "intern") return res.status(404).json(notFound);
    const isPatientSelf = access.as === "patient";
    const etablissementId = access.etablissementId;
    if (!etablissementId) return res.status(409).json({ success: false, message: "Associez d'abord votre compte à votre médecin avant de déclarer une allergie." });
    const data = req.body as Infer<typeof createAllergySchema>;
    const [item] = await db.insert(patientAllergy).values({ id: randomUUID(), patientId: access.patientId, etablissementId, allergyType: data.allergyType, substance: data.substance, manifestations: data.manifestations ?? null, severity: isPatientSelf ? null : data.severity ?? null, discoveredAt: data.discoveredAt ?? null, informationSource: isPatientSelf ? "Déclaration du patient depuis l’application mobile" : data.informationSource ?? null, status: isPatientSelf ? "SUSPECTED" : data.status, notes: data.notes ?? null, createdByUserId: getActor(res)! }).returning();
    await writeAudit(access, getActor(res)!, "CREATE", "ALLERGY", item!.id);
    // Une allergie déclarée après la prescription peut concerner un traitement en cours (P4).
    await evaluateInteractionAlertSafely(access.patientId);
    return res.status(201).json({ success: true, item });
  } catch (error) { console.error("Patient allergy creation failed"); return res.status(500).json({ success: false, message: "Impossible d'enregistrer cette allergie." }); }
});
router.post("/patients/:patientId/consultations", requireAuthentication, requireRole("medecin"), validate({ params: patientIdParam, body: createConsultationSchema }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const data = req.body as Infer<typeof createConsultationSchema>;
    if (data.diagnosisId) {
      const [diagnosis] = await db.select({ id: patientDiagnosis.id }).from(patientDiagnosis).where(and(eq(patientDiagnosis.id, data.diagnosisId), eq(patientDiagnosis.patientId, access.patientId))).limit(1);
      if (!diagnosis) return res.status(400).json({ success: false, message: "Le diagnostic sélectionné n’appartient pas à ce patient." });
    }
    const [item] = await db.insert(consultation).values({ id: randomUUID(), patientId: access.patientId, etablissementId: access.etablissementId, doctorId: access.doctorId, diagnosisId: data.diagnosisId ?? null, occurredAt: new Date(data.occurredAt), reason: data.reason, symptoms: data.symptoms ?? null, history: data.history ?? null, examination: data.examination ?? null, diagnosticHypothesis: data.diagnosticHypothesis ?? null, conclusion: data.conclusion ?? null, plan: data.plan ?? null, recommendations: data.recommendations ?? null, createdByUserId: getActor(res)! }).returning();
    await writeAudit(access, getActor(res)!, "CREATE", "CONSULTATION", item!.id);
    return res.status(201).json({ success: true, item });
  } catch (error) { console.error("Consultation creation failed"); return res.status(500).json({ success: false, message: "Impossible d'enregistrer la consultation." }); }
});
router.post("/patients/:patientId/diagnoses", requireAuthentication, requireRole("medecin"), validate({ params: patientIdParam, body: createDiagnosisSchema }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const data = req.body as Infer<typeof createDiagnosisSchema>;
    const [item] = await db.insert(patientDiagnosis).values({ id: randomUUID(), patientId: access.patientId, etablissementId: access.etablissementId, name: data.name, code: data.code ?? null, description: data.description ?? null, diagnosedAt: data.diagnosedAt ?? null, status: data.status, certainty: data.certainty, notes: data.notes ?? null, createdByUserId: getActor(res)! }).returning();
    await writeAudit(access, getActor(res)!, "CREATE", "DIAGNOSIS", item!.id);
    return res.status(201).json({ success: true, item });
  } catch (error) { console.error("Diagnosis creation failed"); return res.status(500).json({ success: false, message: "Impossible d'enregistrer le diagnostic." }); }
});
router.post("/patients/:patientId/vital-signs", requireAuthentication, requireRole("medecin"), validate({ params: patientIdParam, body: createVitalSignSchema }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const data = req.body as Infer<typeof createVitalSignSchema>;
    const [item] = await db.insert(vitalSign).values({ id: randomUUID(), patientId: access.patientId, etablissementId: access.etablissementId, measurementType: data.measurementType, value: data.value, unit: data.unit, measuredAt: new Date(data.measuredAt), source: data.source ?? "PROFESSIONAL_ENTRY", notes: data.notes ?? null, createdByUserId: getActor(res)! }).returning();
    await writeAudit(access, getActor(res)!, "CREATE", "VITAL_SIGN", item!.id);
    return res.status(201).json({ success: true, item });
  } catch (error) { console.error("Vital sign creation failed"); return res.status(500).json({ success: false, message: "Impossible d'enregistrer cette mesure." }); }
});

// ===== Corrections des entrées (médecin qui suit le patient, entrées produites dans son établissement) =====
// Une entrée n'est jamais réécrite sans trace : les anciennes valeurs, le motif et l'auteur vont dans medical_record_revision.
type EditableTable = typeof medicalHistory | typeof patientAllergy | typeof patientDiagnosis | typeof consultation | typeof vitalSign;
type Editable = { path: string; table: EditableTable; entityType: string; label: string; schema: import("zod").ZodType; fields: readonly string[]; timestamps?: readonly string[] };
const editables: Editable[] = [
  { path: "medical-history", table: medicalHistory, entityType: "MEDICAL_HISTORY", label: "Antécédent", schema: updateHistorySchema, fields: ["type", "description", "startedAt", "endedAt", "status", "notes"] },
  { path: "allergies", table: patientAllergy, entityType: "ALLERGY", label: "Allergie", schema: updateAllergySchema, fields: ["allergyType", "substance", "manifestations", "severity", "discoveredAt", "informationSource", "status", "notes"] },
  { path: "diagnoses", table: patientDiagnosis, entityType: "DIAGNOSIS", label: "Diagnostic", schema: updateDiagnosisSchema, fields: ["name", "code", "description", "diagnosedAt", "status", "certainty", "notes"] },
  { path: "consultations", table: consultation, entityType: "CONSULTATION", label: "Consultation", schema: updateConsultationSchema, fields: ["occurredAt", "reason", "diagnosisId", "symptoms", "history", "examination", "diagnosticHypothesis", "conclusion", "plan", "recommendations"], timestamps: ["occurredAt"] },
  { path: "vital-signs", table: vitalSign, entityType: "VITAL_SIGN", label: "Mesure", schema: updateVitalSignSchema, fields: ["measurementType", "value", "unit", "measuredAt", "notes"], timestamps: ["measuredAt"] },
];

for (const editable of editables) {
  router.patch(`/patients/:patientId/${editable.path}/:entryId`, requireAuthentication, requireRole("medecin"), validate({ params: entryParams, body: editable.schema }), async (req, res) => {
    try {
      const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
      if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
      const table = editable.table;
      const [current] = await db.select().from(table).where(and(eq(table.id, String(req.params.entryId)), eq(table.patientId, access.patientId), eq(table.etablissementId, access.etablissementId))).limit(1);
      if (!current) return res.status(404).json({ success: false, message: `${editable.label} introuvable dans votre établissement.` });

      const { reason: correctionReason, consultationReason, ...rest } = req.body as Record<string, unknown> & { reason: string; consultationReason?: string };
      // Le motif de la consultation s'appelle `consultationReason` dans la requête, `reason` étant le motif de la correction.
      const changes = editable.entityType === "CONSULTATION" ? { ...rest, reason: consultationReason } : rest;
      if (editable.entityType === "CONSULTATION" && typeof changes.diagnosisId === "string") {
        const [diagnosis] = await db.select({ id: patientDiagnosis.id }).from(patientDiagnosis).where(and(eq(patientDiagnosis.id, changes.diagnosisId), eq(patientDiagnosis.patientId, access.patientId))).limit(1);
        if (!diagnosis) return res.status(400).json({ success: false, message: "Le diagnostic sélectionné n’appartient pas à ce patient." });
      }
      const diff = diffEntry(current as Record<string, unknown>, changes, editable.fields, editable.timestamps);
      if (!diff.changedFields.length) return res.status(400).json({ success: false, code: "NO_CHANGE", message: "Aucune modification par rapport à l’entrée actuelle." });

      const actor = res.locals.user!.id;
      const [, , [item]] = await db.batch([
        db.insert(medicalRecordRevision).values({ patientId: access.patientId, etablissementId: access.etablissementId, entityType: editable.entityType, entityId: current.id, changedFields: diff.changedFields, previousValues: diff.previousValues, newValues: diff.newValues, reason: correctionReason, actorUserId: actor }),
        auditStatement({ actorUserId: actor, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "UPDATE", entityType: editable.entityType, entityId: current.id, metadata: { changedFields: diff.changedFields } }),
        db.update(table).set(toColumnValues(diff.newValues, editable.timestamps)).where(eq(table.id, current.id)).returning(),
      ] as unknown as [BatchItem<"pg">, BatchItem<"pg">, BatchItem<"pg">]) as unknown as [unknown, unknown, Record<string, unknown>[]];
      // Allergie confirmée, écartée ou modifiée : l'analyse des traitements en cours est refaite (P4).
      if (editable.entityType === "ALLERGY") await evaluateInteractionAlertSafely(access.patientId);
      return res.json({ success: true, item, changedFields: diff.changedFields });
    } catch (error) {
      console.error("Medical record correction failed", error);
      return res.status(500).json({ success: false, message: "Impossible d’enregistrer la correction." });
    }
  });
}

/** Historique des corrections d'une entrée : lecture pour le médecin et le stagiaire affecté, dans leur établissement. */
router.get("/patients/:patientId/revisions/:entryId", requireAuthentication, requireRole("medecin", "stagiaire", "psychologue"), validate({ params: entryParams }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor", "intern", "psychologist"]);
    if (!access.allowed || access.as === "patient") return res.status(404).json(notFound);
    const revisions = await db.select({ revision: medicalRecordRevision, actorName: user.name }).from(medicalRecordRevision)
      .innerJoin(user, eq(medicalRecordRevision.actorUserId, user.id))
      .where(and(eq(medicalRecordRevision.patientId, access.patientId), eq(medicalRecordRevision.entityId, String(req.params.entryId)), eq(medicalRecordRevision.etablissementId, access.etablissementId)))
      .orderBy(desc(medicalRecordRevision.createdAt));
    return res.json({ success: true, revisions: revisions.map(({ revision, actorName }) => ({ ...revision, actorName })) });
  } catch (error) {
    console.error("Revision history read failed", error);
    return res.status(500).json({ success: false, message: "Impossible de charger l’historique des corrections." });
  }
});

router.get("/patients/:patientId/timeline", requireAuthentication, requireRole("medecin", "stagiaire", "psychologue"), validate({ params: patientIdParam }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    const [histories, consultations, diagnoses, measurements, hivDiagnoses, hivTests, hivStages, infections, statusEvents, prescriptions, labs, appointments] = await Promise.all([
      db.select().from(medicalHistory).where(recordScope(medicalHistory, access.patientId, access.etablissementFilter)),
      db.select().from(consultation).where(recordScope(consultation, access.patientId, access.etablissementFilter)),
      db.select().from(patientDiagnosis).where(recordScope(patientDiagnosis, access.patientId, access.etablissementFilter)),
      db.select().from(vitalSign).where(recordScope(vitalSign, access.patientId, access.etablissementFilter)),
      db.select().from(hivDiagnosis).where(recordScope(hivDiagnosis, access.patientId, access.etablissementFilter)),
      db.select().from(hivDiagnosticTest).where(and(recordScope(hivDiagnosticTest, access.patientId, access.etablissementFilter), isNull(hivDiagnosticTest.retractedAt))),
      db.select().from(hivClinicalStage).where(and(recordScope(hivClinicalStage, access.patientId, access.etablissementFilter), isNull(hivClinicalStage.retractedAt))),
      db.select().from(opportunisticInfection).where(and(recordScope(opportunisticInfection, access.patientId, access.etablissementFilter), isNull(opportunisticInfection.retractedAt))),
      db.select().from(patientCareStatusEvent).where(recordScope(patientCareStatusEvent, access.patientId, access.etablissementFilter)),
      // Ordonnances validées (les brouillons ne sont pas des événements de soin), biologie VIH non retirée, rendez-vous clôturés.
      db.select({ id: prescription.id, number: prescription.number, validatedAt: prescription.validatedAt, status: prescription.status, updatedAt: prescription.updatedAt }).from(prescription)
        .where(and(recordScope(prescription, access.patientId, access.etablissementFilter), isNotNull(prescription.validatedAt))),
      db.select({ id: hivLabResult.id, type: hivLabResult.type, value: hivLabResult.value, belowDetection: hivLabResult.belowDetection, sampledOn: hivLabResult.sampledOn }).from(hivLabResult)
        .where(and(recordScope(hivLabResult, access.patientId, access.etablissementFilter), isNull(hivLabResult.retractedAt))),
      db.select({ id: appointment.id, type: appointment.type, scheduledAt: appointment.scheduledAt, status: appointment.status }).from(appointment)
        .where(and(recordScope(appointment, access.patientId, access.etablissementFilter), inArray(appointment.status, ["COMPLETED", "MISSED"]))),
    ]);
    const events = [
      ...histories.map((item) => ({ id: item.id, type: "MEDICAL_HISTORY", date: item.createdAt, title: item.description, status: item.status })),
      ...consultations.map((item) => ({ id: item.id, type: "CONSULTATION", date: item.occurredAt, title: item.reason, status: "RECORDED" })),
      ...diagnoses.map((item) => ({ id: item.id, type: "DIAGNOSIS", date: item.diagnosedAt ?? item.createdAt, title: item.name, status: item.certainty })),
      ...hivDiagnoses.flatMap((item) => [
        { id: item.id, type: "HIV_DIAGNOSIS", date: item.diagnosedOn, title: "Premier test VIH positif", status: item.status },
        ...(item.confirmedOn ? [{ id: `${item.id}-confirmed`, type: "HIV_DIAGNOSIS", date: item.confirmedOn, title: "Diagnostic VIH confirmé", status: "CONFIRMED" }] : []),
      ]),
      ...hivTests.map((item) => ({ id: item.id, type: "HIV_TEST", date: item.performedOn, title: `Test VIH (${item.testType})`, status: item.result })),
      ...hivStages.map((item) => ({ id: item.id, type: "HIV_STAGE", date: item.assessedOn, title: `Stade clinique OMS ${item.stage}`, status: "RECORDED" })),
      ...infections.flatMap((item) => [
        { id: item.id, type: "OPPORTUNISTIC_INFECTION", date: item.diagnosedOn, title: item.otherName ?? item.condition, status: item.certainty },
        ...(item.endedOn ? [{ id: `${item.id}-ended`, type: "OPPORTUNISTIC_INFECTION", date: item.endedOn, title: item.otherName ?? item.condition, status: item.status }] : []),
      ]),
      ...prescriptions.flatMap((item) => [
        { id: item.id, type: "PRESCRIPTION", date: item.validatedAt!, title: `Ordonnance ${item.number ?? ""}`.trim(), status: "VALIDATED" },
        ...(item.status === "COMPLETED" || item.status === "CANCELLED" ? [{ id: `${item.id}-end`, type: "PRESCRIPTION", date: item.updatedAt, title: `Ordonnance ${item.number ?? ""}`.trim(), status: item.status }] : []),
      ]),
      ...labs.map((item) => ({ id: item.id, type: "HIV_LAB", date: item.sampledOn, title: item.type === "VIRAL_LOAD" ? `Charge virale : ${item.belowDetection ? "indétectable" : `${item.value} copies/mL`}` : `CD4 : ${item.value} /µL`, status: "RECORDED" })),
      ...appointments.map((item) => ({ id: item.id, type: "APPOINTMENT", date: item.scheduledAt, title: item.type, status: item.status })),
      ...statusEvents.map((item) => ({ id: item.id, type: "CARE_STATUS", date: item.effectiveOn, title: item.status, status: item.correction ? "CORRECTION" : "RECORDED" })),
      ...measurements.map((item) => ({ id: item.id, type: "VITAL_SIGN", date: item.measuredAt, title: `${item.measurementType}: ${item.value} ${item.unit}`, status: "RECORDED" })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    await writeAudit(access, getActor(res)!, "READ", "TIMELINE");
    return res.json({ success: true, events });
  } catch (error) { console.error("Medical timeline read failed"); return res.status(500).json({ success: false, message: "Impossible de charger la chronologie médicale." }); }
});

export default router;
