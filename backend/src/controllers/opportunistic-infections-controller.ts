import type { Request, Response } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../db/index.js";
import { hivClinicalStage, medicalRecordRevision, opportunisticInfection, patient, user } from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { auditPatientRead, auditStatement, recordAudit } from "../services/audit.js";
import { stageSummary } from "../services/hiv-diagnosis.rules.js";
import { today } from "../services/hiv-labs.js";
import { infectionWarnings, validateInfection } from "../services/opportunistic-infection.rules.js";
import { loadPatientAccess } from "../services/patient-access.js";
import { diffEntry } from "../services/record-revision.rules.js";
import type { InfectionInput } from "../zod-schema/opportunistic-infections.js";

/**
 * Infections opportunistes (P2.6). Lecture : toute personne ayant accès au dossier (le patient ne voit ni les saisies
 * retirées ni les avertissements). Écriture, correction et retrait : médecin traitant uniquement.
 */

type Locals = Partial<AuthenticatedLocals>;
const retractor = alias(user, "retractor");
const notFound = { success: false, message: "Patient introuvable ou non suivi par vous." };
const fail = (res: Response, message: string, error: unknown) => { console.error(message, error); return res.status(500).json({ success: false, message }); };
const FIELDS = ["condition", "otherName", "certainty", "status", "site", "diagnosisMethod", "onsetOn", "diagnosedOn", "endedOn", "treatment", "treatmentStartedOn", "treatmentEndedOn", "notes"] as const;

const normalize = ({ reason: _reason, ...body }: InfectionInput) => ({
  condition: body.condition, certainty: body.certainty, status: body.status, diagnosedOn: body.diagnosedOn,
  otherName: body.condition === "OTHER" ? body.otherName || null : null,
  site: body.site || null, diagnosisMethod: body.diagnosisMethod || null, onsetOn: body.onsetOn ?? null, endedOn: body.endedOn ?? null,
  treatment: body.treatment || null, treatmentStartedOn: body.treatmentStartedOn ?? null, treatmentEndedOn: body.treatmentEndedOn ?? null, notes: body.notes || null,
});

export const getInfections = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "OPPORTUNISTIC_INFECTIONS");
    const isPatient = access.as === "patient";
    const scope = (table: typeof opportunisticInfection | typeof hivClinicalStage) =>
      and(eq(table.patientId, access.patientId), access.etablissementFilter ? eq(table.etablissementId, access.etablissementFilter) : undefined);
    const rows = await db.select({ infection: opportunisticInfection, enteredBy: user.name, retractedBy: retractor.name }).from(opportunisticInfection)
      .innerJoin(user, eq(opportunisticInfection.createdByUserId, user.id)).leftJoin(retractor, eq(opportunisticInfection.retractedByUserId, retractor.id))
      .where(and(scope(opportunisticInfection), isPatient ? isNull(opportunisticInfection.retractedAt) : undefined))
      .orderBy(desc(opportunisticInfection.diagnosedOn), desc(opportunisticInfection.createdAt));
    const infections = rows.map(({ infection, enteredBy, retractedBy }) => ({ ...infection, enteredBy, retractedBy }));
    let warnings: ReturnType<typeof infectionWarnings> = [];
    if (!isPatient) {
      const stages = await db.select({ stage: hivClinicalStage.stage, assessedOn: hivClinicalStage.assessedOn, retractedAt: hivClinicalStage.retractedAt }).from(hivClinicalStage).where(scope(hivClinicalStage));
      warnings = infectionWarnings(infections, stageSummary(stages).highest, today());
    }
    return res.status(200).json({ success: true, infections, warnings });
  } catch (error) {
    return fail(res, "Impossible de charger les infections opportunistes.", error);
  }
};

const doctorWriteAccess = async (patientId: string, res: Response<unknown, Locals>) => {
  const access = await loadPatientAccess(res.locals.user!, patientId, ["doctor"]);
  if (!access.allowed || access.as !== "doctor") { res.status(404).json(notFound); return null; }
  const [target] = await db.select({ dateOfBirth: patient.dateOfBirth, anonymizedAt: patient.anonymizedAt }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
  if (target?.anonymizedAt) { res.status(409).json({ success: false, message: "Ce patient a supprimé son compte." }); return null; }
  return { ...access, dateOfBirth: target?.dateOfBirth ?? null };
};

export const createInfection = async (req: Request<{ patientId: string }, {}, InfectionInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await doctorWriteAccess(req.params.patientId, res);
    if (!access) return;
    const values = normalize(req.body);
    const invalid = validateInfection(values, today(), access.dateOfBirth);
    if (invalid) return res.status(400).json({ success: false, message: invalid });
    const [created] = await db.insert(opportunisticInfection).values({ ...values, patientId: access.patientId, etablissementId: access.etablissementId, createdByUserId: res.locals.user!.id }).returning({ id: opportunisticInfection.id });
    await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "CREATE", entityType: "OPPORTUNISTIC_INFECTION", entityId: created?.id ?? null });
    return res.status(201).json({ success: true, message: "Affection enregistrée." });
  } catch (error) {
    return fail(res, "Impossible d'enregistrer l'affection.", error);
  }
};

/** Correction (évolution, résolution, erreur) : motif obligatoire, anciennes valeurs conservées dans l'historique. */
export const updateInfection = async (req: Request<{ patientId: string; infectionId: string }, {}, InfectionInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await doctorWriteAccess(req.params.patientId, res);
    if (!access) return;
    const reason = req.body.reason;
    if (!reason) return res.status(400).json({ success: false, code: "REASON_REQUIRED", message: "Indiquez le motif de la modification." });
    const [current] = await db.select().from(opportunisticInfection)
      .where(and(eq(opportunisticInfection.id, req.params.infectionId), eq(opportunisticInfection.patientId, access.patientId), eq(opportunisticInfection.etablissementId, access.etablissementId))).limit(1);
    if (!current) return res.status(404).json({ success: false, message: "Affection introuvable." });
    if (current.retractedAt) return res.status(409).json({ success: false, message: "Cette saisie a été retirée : elle ne peut plus être modifiée." });
    const values = normalize(req.body);
    const invalid = validateInfection(values, today(), access.dateOfBirth);
    if (invalid) return res.status(400).json({ success: false, message: invalid });
    const diff = diffEntry(current as Record<string, unknown>, values, FIELDS);
    if (!diff.changedFields.length) return res.status(400).json({ success: false, code: "NO_CHANGE", message: "Aucune modification par rapport à la saisie actuelle." });
    const actor = res.locals.user!.id;
    await db.batch([
      db.insert(medicalRecordRevision).values({ patientId: access.patientId, etablissementId: access.etablissementId, entityType: "OPPORTUNISTIC_INFECTION", entityId: current.id, changedFields: diff.changedFields, previousValues: diff.previousValues, newValues: diff.newValues, reason, actorUserId: actor }),
      auditStatement({ actorUserId: actor, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "UPDATE", entityType: "OPPORTUNISTIC_INFECTION", entityId: current.id, metadata: { changedFields: diff.changedFields } }),
      db.update(opportunisticInfection).set({ ...diff.newValues, updatedAt: new Date() }).where(eq(opportunisticInfection.id, current.id)),
    ]);
    return res.status(200).json({ success: true, message: "Affection modifiée.", changedFields: diff.changedFields });
  } catch (error) {
    return fail(res, "Impossible de modifier l'affection.", error);
  }
};

/** Retrait d'une saisie erronée : elle reste visible (barrée) pour l'équipe et ne compte plus. */
export const retractInfection = async (req: Request<{ patientId: string; infectionId: string }, {}, { reason: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await doctorWriteAccess(req.params.patientId, res);
    if (!access) return;
    const [updated] = await db.update(opportunisticInfection).set({ retractedAt: new Date(), retractedByUserId: res.locals.user!.id, retractionReason: req.body.reason })
      .where(and(eq(opportunisticInfection.id, req.params.infectionId), eq(opportunisticInfection.patientId, access.patientId), eq(opportunisticInfection.etablissementId, access.etablissementId), isNull(opportunisticInfection.retractedAt)))
      .returning({ id: opportunisticInfection.id });
    if (!updated) return res.status(404).json({ success: false, message: "Saisie introuvable ou déjà retirée." });
    await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "RETRACT", entityType: "OPPORTUNISTIC_INFECTION", entityId: updated.id });
    return res.status(200).json({ success: true, message: "Saisie retirée." });
  } catch (error) {
    return fail(res, "Impossible de retirer cette saisie.", error);
  }
};
