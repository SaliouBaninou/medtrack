import type { Request, Response } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import { alias, type PgColumn } from "drizzle-orm/pg-core";
import { db } from "../db/index.js";
import { hivClinicalStage, hivDiagnosis, hivDiagnosticTest, medicalRecordRevision, patient, user } from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { auditPatientRead, auditStatement, recordAudit } from "../services/audit.js";
import { diagnosisWarnings, stageSummary, validateDiagnosis } from "../services/hiv-diagnosis.rules.js";
import { today } from "../services/hiv-labs.js";
import { loadPatientAccess } from "../services/patient-access.js";
import { diffEntry } from "../services/record-revision.rules.js";
import type { HivStageInput, HivTestInput, SaveHivDiagnosisInput } from "../zod-schema/hiv-diagnosis.js";

type Locals = Partial<AuthenticatedLocals>;
const retractor = alias(user, "retractor");
const notFound = { success: false, message: "Patient introuvable ou non suivi par vous." };
const fail = (res: Response, message: string, error: unknown) => { console.error(message, error); return res.status(500).json({ success: false, message }); };
const DIAGNOSIS_FIELDS = ["status", "hivType", "diagnosedOn", "confirmedOn", "careEntryOn", "transmissionMode", "notes"] as const;

/** Fiche diagnostic, tests, stades OMS, résumé et avertissements. Le patient ne voit ni les saisies retirées ni les avertissements. */
export const getHivDiagnosis = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "HIV_DIAGNOSIS");
    const scope = (table: { patientId: PgColumn; etablissementId: PgColumn }) =>
      and(eq(table.patientId, access.patientId), access.etablissementFilter ? eq(table.etablissementId, access.etablissementFilter) : undefined);
    const isPatient = access.as === "patient";
    const [diagnosis] = await db.select({ diagnosis: hivDiagnosis, createdBy: user.name }).from(hivDiagnosis).innerJoin(user, eq(hivDiagnosis.createdByUserId, user.id))
      .where(scope(hivDiagnosis)).orderBy(desc(hivDiagnosis.updatedAt)).limit(1);
    const tests = await db.select({ test: hivDiagnosticTest, enteredBy: user.name, retractedBy: retractor.name }).from(hivDiagnosticTest)
      .innerJoin(user, eq(hivDiagnosticTest.createdByUserId, user.id)).leftJoin(retractor, eq(hivDiagnosticTest.retractedByUserId, retractor.id))
      .where(and(scope(hivDiagnosticTest), isPatient ? isNull(hivDiagnosticTest.retractedAt) : undefined)).orderBy(desc(hivDiagnosticTest.performedOn));
    const stages = await db.select({ stage: hivClinicalStage, enteredBy: user.name, retractedBy: retractor.name }).from(hivClinicalStage)
      .innerJoin(user, eq(hivClinicalStage.createdByUserId, user.id)).leftJoin(retractor, eq(hivClinicalStage.retractedByUserId, retractor.id))
      .where(and(scope(hivClinicalStage), isPatient ? isNull(hivClinicalStage.retractedAt) : undefined)).orderBy(desc(hivClinicalStage.assessedOn));
    const testRows = tests.map(({ test, enteredBy, retractedBy }) => ({ ...test, enteredBy, retractedBy }));
    const stageRows = stages.map(({ stage, enteredBy, retractedBy }) => ({ ...stage, enteredBy, retractedBy }));
    return res.status(200).json({
      success: true,
      diagnosis: diagnosis ? { ...diagnosis.diagnosis, createdBy: diagnosis.createdBy } : null,
      tests: testRows,
      stages: stageRows,
      stage: stageSummary(stageRows),
      warnings: isPatient ? [] : diagnosisWarnings(diagnosis?.diagnosis ?? null, testRows),
    });
  } catch (error) {
    return fail(res, "Impossible de charger le diagnostic VIH.", error);
  }
};

/** Création de la fiche, ou modification (motif obligatoire, anciennes valeurs dans l'historique des corrections). */
export const saveHivDiagnosis = async (req: Request<{ patientId: string }, {}, SaveHivDiagnosisInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const [target] = await db.select({ dateOfBirth: patient.dateOfBirth, anonymizedAt: patient.anonymizedAt }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (target?.anonymizedAt) return res.status(409).json({ success: false, message: "Ce patient a supprimé son compte." });
    const { reason, ...body } = req.body;
    const values = { ...body, confirmedOn: body.confirmedOn ?? null, careEntryOn: body.careEntryOn ?? null, transmissionMode: body.transmissionMode ?? null, notes: body.notes || null };
    const invalid = validateDiagnosis(values, today(), target?.dateOfBirth ?? null);
    if (invalid) return res.status(400).json({ success: false, message: invalid });
    const actor = res.locals.user!.id;
    const [current] = await db.select().from(hivDiagnosis).where(and(eq(hivDiagnosis.patientId, access.patientId), eq(hivDiagnosis.etablissementId, access.etablissementId))).limit(1);

    if (!current) {
      const [created] = await db.insert(hivDiagnosis).values({ ...values, patientId: access.patientId, etablissementId: access.etablissementId, createdByUserId: actor }).returning();
      await recordAudit({ actorUserId: actor, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "CREATE", entityType: "HIV_DIAGNOSIS", entityId: created?.id ?? null });
      return res.status(201).json({ success: true, message: "Diagnostic VIH enregistré.", diagnosis: created });
    }
    if (!reason) return res.status(400).json({ success: false, code: "REASON_REQUIRED", message: "Indiquez le motif de la modification." });
    const diff = diffEntry(current as Record<string, unknown>, values, DIAGNOSIS_FIELDS);
    if (!diff.changedFields.length) return res.status(400).json({ success: false, code: "NO_CHANGE", message: "Aucune modification par rapport à la fiche actuelle." });
    await db.batch([
      db.insert(medicalRecordRevision).values({ patientId: access.patientId, etablissementId: access.etablissementId, entityType: "HIV_DIAGNOSIS", entityId: current.id, changedFields: diff.changedFields, previousValues: diff.previousValues, newValues: diff.newValues, reason, actorUserId: actor }),
      auditStatement({ actorUserId: actor, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "UPDATE", entityType: "HIV_DIAGNOSIS", entityId: current.id, metadata: { changedFields: diff.changedFields } }),
      db.update(hivDiagnosis).set({ ...diff.newValues, updatedAt: new Date() }).where(eq(hivDiagnosis.id, current.id)),
    ]);
    return res.status(200).json({ success: true, message: "Diagnostic VIH modifié.", changedFields: diff.changedFields });
  } catch (error) {
    return fail(res, "Impossible d'enregistrer le diagnostic VIH.", error);
  }
};

const doctorAccess = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
  if (!access.allowed || access.as !== "doctor") { res.status(404).json(notFound); return null; }
  return access;
};

export const addHivTest = async (req: Request<{ patientId: string }, {}, HivTestInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await doctorAccess(req, res);
    if (!access) return;
    if (req.body.performedOn > today()) return res.status(400).json({ success: false, message: "La date du test ne peut pas être dans le futur." });
    const [row] = await db.insert(hivDiagnosticTest).values({ ...req.body, testName: req.body.testName || null, laboratory: req.body.laboratory || null, notes: req.body.notes || null, patientId: access.patientId, etablissementId: access.etablissementId, createdByUserId: res.locals.user!.id }).returning({ id: hivDiagnosticTest.id });
    await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "CREATE", entityType: "HIV_DIAGNOSTIC_TEST", entityId: row?.id ?? null });
    return res.status(201).json({ success: true, message: "Test enregistré." });
  } catch (error) {
    return fail(res, "Impossible d'enregistrer le test.", error);
  }
};

export const addHivStage = async (req: Request<{ patientId: string }, {}, HivStageInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await doctorAccess(req, res);
    if (!access) return;
    if (req.body.assessedOn > today()) return res.status(400).json({ success: false, message: "La date d'évaluation ne peut pas être dans le futur." });
    const [row] = await db.insert(hivClinicalStage).values({ ...req.body, notes: req.body.notes || null, patientId: access.patientId, etablissementId: access.etablissementId, createdByUserId: res.locals.user!.id }).returning({ id: hivClinicalStage.id });
    await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "CREATE", entityType: "HIV_CLINICAL_STAGE", entityId: row?.id ?? null });
    return res.status(201).json({ success: true, message: "Stade OMS enregistré." });
  } catch (error) {
    return fail(res, "Impossible d'enregistrer le stade OMS.", error);
  }
};

/** Retirer un test ou un stade saisi par erreur : il reste visible (barré) pour l'équipe et ne compte plus. */
const retract = (kind: "test" | "stage") => async (req: Request<{ patientId: string; itemId: string }, {}, { reason: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await doctorAccess(req, res);
    if (!access) return;
    const table = kind === "test" ? hivDiagnosticTest : hivClinicalStage;
    const [updated] = await db.update(table).set({ retractedAt: new Date(), retractedByUserId: res.locals.user!.id, retractionReason: req.body.reason })
      .where(and(eq(table.id, req.params.itemId), eq(table.patientId, access.patientId), eq(table.etablissementId, access.etablissementId), isNull(table.retractedAt)))
      .returning({ id: table.id });
    if (!updated) return res.status(404).json({ success: false, message: "Saisie introuvable ou déjà retirée." });
    await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "RETRACT", entityType: kind === "test" ? "HIV_DIAGNOSTIC_TEST" : "HIV_CLINICAL_STAGE", entityId: updated.id });
    return res.status(200).json({ success: true, message: kind === "test" ? "Test retiré." : "Stade retiré." });
  } catch (error) {
    return fail(res, "Impossible de retirer cette saisie.", error);
  }
};
export const retractHivTest = retract("test");
export const retractHivStage = retract("stage");
