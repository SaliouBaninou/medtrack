import { Router } from "express";
import { and, desc, eq } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { infer as Infer } from "zod";
import { randomUUID } from "node:crypto";
import { db } from "../db/index.js";
import { consultation, doctor, medicalHistory, medicalRecord, patient, patientAllergy, patientDiagnosis, user, vitalSign } from "../db/schema.js";
import { loadPatientAccess } from "../services/patient-access.js";
import { recordAudit } from "../services/audit.js";
import { requireAuthentication, requireRole } from "../middleware/authentication.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { validate } from "../utils/schema-validator.js";
import { createAllergySchema, createConsultationSchema, createDiagnosisSchema, createHistorySchema, createVitalSignSchema, patientIdParam } from "../zod-schema/medical-records.js";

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

router.get("/patients/:patientId/medical-record", requireAuthentication, requireRole("medecin", "stagiaire", "patient"), validate({ params: patientIdParam }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern"]);
    if (!access.allowed) return res.status(404).json(notFound);
    const { etablissementFilter } = access;
    const [identity] = await db.select({ patient, user: { id: user.id, name: user.name, email: user.email, image: user.image } }).from(patient).innerJoin(user, eq(patient.userId, user.id)).where(eq(patient.id, access.patientId));
    const [record] = await db.select().from(medicalRecord).where(eq(medicalRecord.patientId, access.patientId));
    const histories = await db.select().from(medicalHistory).where(recordScope(medicalHistory, access.patientId, etablissementFilter)).orderBy(desc(medicalHistory.createdAt));
    const allergies = await db.select().from(patientAllergy).where(recordScope(patientAllergy, access.patientId, etablissementFilter)).orderBy(desc(patientAllergy.createdAt));
    const consultations = await db.select({ consultation, doctorName: user.name, diagnosis: { id: patientDiagnosis.id, name: patientDiagnosis.name, certainty: patientDiagnosis.certainty } }).from(consultation).innerJoin(doctor, eq(consultation.doctorId, doctor.id)).innerJoin(user, eq(doctor.userId, user.id)).leftJoin(patientDiagnosis, eq(consultation.diagnosisId, patientDiagnosis.id)).where(recordScope(consultation, access.patientId, etablissementFilter)).orderBy(desc(consultation.occurredAt));
    const diagnoses = await db.select().from(patientDiagnosis).where(recordScope(patientDiagnosis, access.patientId, etablissementFilter)).orderBy(desc(patientDiagnosis.createdAt));
    const measurements = await db.select().from(vitalSign).where(recordScope(vitalSign, access.patientId, etablissementFilter)).orderBy(desc(vitalSign.measuredAt));
    await writeAudit(access, getActor(res)!, "READ", "MEDICAL_RECORD", record?.id);
    return res.json({ success: true, patient: identity, record: record ?? null, histories, allergies, consultations, diagnoses, vitalSigns: measurements });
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

router.get("/patients/:patientId/timeline", requireAuthentication, requireRole("medecin", "stagiaire"), validate({ params: patientIdParam }), async (req, res) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor", "intern"]);
    if (!access.allowed) return res.status(404).json(notFound);
    const [histories, consultations, diagnoses, measurements] = await Promise.all([
      db.select().from(medicalHistory).where(recordScope(medicalHistory, access.patientId, access.etablissementFilter)),
      db.select().from(consultation).where(recordScope(consultation, access.patientId, access.etablissementFilter)),
      db.select().from(patientDiagnosis).where(recordScope(patientDiagnosis, access.patientId, access.etablissementFilter)),
      db.select().from(vitalSign).where(recordScope(vitalSign, access.patientId, access.etablissementFilter)),
    ]);
    const events = [
      ...histories.map((item) => ({ id: item.id, type: "MEDICAL_HISTORY", date: item.createdAt, title: item.description, status: item.status })),
      ...consultations.map((item) => ({ id: item.id, type: "CONSULTATION", date: item.occurredAt, title: item.reason, status: "RECORDED" })),
      ...diagnoses.map((item) => ({ id: item.id, type: "DIAGNOSIS", date: item.diagnosedAt ?? item.createdAt, title: item.name, status: item.certainty })),
      ...measurements.map((item) => ({ id: item.id, type: "VITAL_SIGN", date: item.measuredAt, title: `${item.measurementType}: ${item.value} ${item.unit}`, status: "RECORDED" })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    await writeAudit(access, getActor(res)!, "READ", "TIMELINE");
    return res.json({ success: true, events });
  } catch (error) { console.error("Medical timeline read failed"); return res.status(500).json({ success: false, message: "Impossible de charger la chronologie médicale." }); }
});

export default router;
