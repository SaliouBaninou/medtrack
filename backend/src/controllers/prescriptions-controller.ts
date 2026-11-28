import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "../db/index.js";
import { auditPatientRead, auditStatement, recordAudit } from "../services/audit.js";
import { arvMedicationIds, currentArvLine, decideTreatmentLine, lineRecordStatement, patientLineSummary } from "../services/treatment-lines.js";
import {
  doctor, etablissement, medication, patient, patientDiagnosis, prescription, prescriptionItem, prescriptionSafetyOverride, user,
} from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { syncPrescriptionDosesSafely } from "../services/dose-generation.js";
import { leavesCare } from "../services/care-status.rules.js";
import { STATUS_TRANSITIONS, blockingUnknownMedications, canRenew, isEditable, quantityInWords, renewalDates, sourceClosure } from "../services/prescription-lifecycle.rules.js";
import { today } from "../services/hiv-labs.js";
import { checkPrescriptionSafety, evaluateOverride, type SafetyReport } from "../services/drug-safety.js";
import { evaluateInteractionAlertSafely } from "../services/other-intakes.js";
import { loadDoctorProfile, loadPatientAccess } from "../services/patient-access.js";
import { normalizeSchedule, planLineChanges, type CurrentLine } from "../services/prescription-lines.js";
import type { PrescriptionBody, Schedule, ValidatePrescriptionInput } from "../zod-schema/prescriptions.js";

type Locals = Partial<AuthenticatedLocals>;
type Params = { patientId: string; prescriptionId: string };

const notFound = { success: false, message: "Patient introuvable ou non suivi par vous." };
const prescriptionNotFound = { success: false, message: "Ordonnance introuvable." };
const fail = (res: Response, message: string, error: unknown) => {
  console.error(message, error);
  return res.status(500).json({ success: false, message });
};

const audit = (patientId: string, actorUserId: string, action: string, entityId: string, etablissementId: string | null = null) =>
  auditStatement({ patientId, actorUserId, actorRole: "medecin", action, entityType: "PRESCRIPTION", entityId, etablissementId });

/** Numéro attribué à la validation : ORD-AAAA-NNNNNN (année de Libreville). */
const nextNumber = sql<string>`'ORD-' || to_char(now() AT TIME ZONE 'Africa/Libreville', 'YYYY') || '-' || lpad(nextval('prescription_number_seq')::text, 6, '0')`;
const validator = alias(user, "validator");
const notInCareMessage = "Ce patient n'est plus suivi (transfert, arrêt ou décès) : remettez-le en suivi actif avant de prescrire ou de reprendre un traitement.";

/** Refus d'enregistrer : alertes à justifier, ou médicaments absents du catalogue actif. */
const safetyGate = (res: Response, report: SafetyReport, override: PrescriptionBody["safetyOverride"], alreadyPrescribedIds: string[] = []) => {
  // Un médicament archivé après la prescription ne bloque pas l'ajustement du reste de l'ordonnance ; un nouvel ajout, si.
  const blocking = blockingUnknownMedications(report.unknownMedicationIds, alreadyPrescribedIds);
  if (blocking.length > 0) {
    res.status(400).json({ success: false, message: "Un médicament ajouté est introuvable ou archivé dans le catalogue : choisissez-en un autre.", unknownMedicationIds: blocking });
    return null;
  }
  const decision = evaluateOverride(report, override);
  if (!decision.ok) {
    res.status(409).json({ success: false, code: "SAFETY_REVIEW_REQUIRED", message: decision.message, missingKeys: decision.missingKeys, safety: report });
    return null;
  }
  return decision;
};

const checkDiagnosis = async (diagnosisId: string | null | undefined, patientId: string, etablissementId: string) => {
  if (!diagnosisId) return true;
  const [row] = await db.select({ id: patientDiagnosis.id }).from(patientDiagnosis)
    .where(and(eq(patientDiagnosis.id, diagnosisId), eq(patientDiagnosis.patientId, patientId), eq(patientDiagnosis.etablissementId, etablissementId))).limit(1);
  return Boolean(row);
};

/** Ordonnances d'un patient avec leurs lignes en vigueur. Le patient ne voit pas les justifications de dérogation. */
const loadPrescriptions = async (where: ReturnType<typeof and>, includeOverrides: boolean) => {
  const headers = await db.select({
    prescription,
    doctorName: user.name,
    validatedByName: validator.name,
    diagnosis: { id: patientDiagnosis.id, name: patientDiagnosis.name },
  }).from(prescription)
    .innerJoin(user, eq(prescription.createdByUserId, user.id))
    .leftJoin(validator, eq(prescription.validatedByUserId, validator.id))
    .leftJoin(patientDiagnosis, eq(prescription.diagnosisId, patientDiagnosis.id))
    .where(where).orderBy(desc(prescription.createdAt));
  const ids = headers.map((row) => row.prescription.id);
  if (ids.length === 0) return [];
  const items = await db.select({
    item: prescriptionItem,
    medication: { id: medication.id, brandName: medication.brandName, inn: medication.inn, dosage: medication.dosage, form: medication.form, route: medication.route },
  }).from(prescriptionItem).innerJoin(medication, eq(prescriptionItem.medicationId, medication.id))
    .where(and(inArray(prescriptionItem.prescriptionId, ids), isNull(prescriptionItem.validTo)))
    .orderBy(prescriptionItem.createdAt);
  const arv = await arvMedicationIds(items.map((entry) => entry.medication.id));
  const overrides = includeOverrides
    ? await db.select().from(prescriptionSafetyOverride).where(inArray(prescriptionSafetyOverride.prescriptionId, ids)).orderBy(desc(prescriptionSafetyOverride.createdAt))
    : [];
  return headers.map((row) => ({
    ...row.prescription,
    doctorName: row.doctorName,
    validatedByName: row.validatedByName,
    diagnosis: row.diagnosis?.id ? row.diagnosis : null,
    items: items.filter((entry) => entry.item.prescriptionId === row.prescription.id).map((entry) => ({ ...entry.item, medication: { ...entry.medication, isArv: arv.has(entry.medication.id) } })),
    ...(includeOverrides ? { safetyOverrides: overrides.filter((entry) => entry.prescriptionId === row.prescription.id) } : {}),
  }));
};

/** Traitement ARV du patient (F07) : ligne en vigueur, médicaments du schéma actuel et historique des lignes. */
export const getPatientTreatmentLines = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "TREATMENT_LINES");
    return res.status(200).json({ success: true, ...(await patientLineSummary(access.patientId, access.etablissementFilter)) });
  } catch (error) {
    return fail(res, "Impossible de charger le traitement ARV.", error);
  }
};

export const listPatientPrescriptions = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "PRESCRIPTIONS");
    const where = and(
      eq(prescription.patientId, access.patientId),
      access.etablissementFilter ? eq(prescription.etablissementId, access.etablissementFilter) : undefined,
      // Le patient ne voit que les ordonnances validées (ni brouillon, ni brouillon abandonné).
      access.as === "patient" ? isNotNull(prescription.validatedAt) : undefined,
    );
    const prescriptions = await loadPrescriptions(where, access.as !== "patient");
    return res.status(200).json({ success: true, prescriptions });
  } catch (error) {
    return fail(res, "Impossible de charger les ordonnances.", error);
  }
};

/** Vue d'ensemble du médecin : ses ordonnances, tous patients confondus. */
export const listDoctorPrescriptions = async (_req: Request, res: Response<unknown, Locals & { validatedQuery?: { status: string } }>) => {
  try {
    const profile = await loadDoctorProfile(res.locals.user!.id);
    if (!profile || profile.status !== "active") return res.status(403).json({ success: false, message: "Un profil médecin actif est requis." });
    const status = res.locals.validatedQuery?.status ?? "ALL";
    const rows = await db.select({ prescription, patientName: user.name, patientId: patient.id })
      .from(prescription).innerJoin(patient, eq(prescription.patientId, patient.id)).innerJoin(user, eq(patient.userId, user.id))
      .where(and(eq(prescription.doctorId, profile.id), eq(prescription.etablissementId, profile.etablissementId), status === "ALL" ? undefined : eq(prescription.status, status)))
      .orderBy(desc(prescription.createdAt)).limit(200);
    const ids = rows.map((row) => row.prescription.id);
    const items = ids.length ? await db.select({ prescriptionId: prescriptionItem.prescriptionId, brandName: medication.brandName })
      .from(prescriptionItem).innerJoin(medication, eq(prescriptionItem.medicationId, medication.id))
      .where(and(inArray(prescriptionItem.prescriptionId, ids), isNull(prescriptionItem.validTo))) : [];
    return res.status(200).json({
      success: true,
      prescriptions: rows.map((row) => ({ ...row.prescription, patientName: row.patientName, medications: items.filter((item) => item.prescriptionId === row.prescription.id).map((item) => item.brandName) })),
    });
  } catch (error) {
    return fail(res, "Impossible de charger vos ordonnances.", error);
  }
};

export const checkSafety = async (req: Request<{ patientId: string }, {}, { medicationIds: string[]; excludePrescriptionId?: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed) return res.status(404).json(notFound);
    const report = await checkPrescriptionSafety({
      patientId: access.patientId,
      medicationIds: req.body.medicationIds,
      ...(req.body.excludePrescriptionId ? { excludePrescriptionId: req.body.excludePrescriptionId } : {}),
    });
    return res.status(200).json({ success: true, safety: report });
  } catch (error) {
    return fail(res, "Impossible de vérifier la sécurité de l'ordonnance.", error);
  }
};

export const createPrescription = async (req: Request<{ patientId: string }, {}, PrescriptionBody>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const [target] = await db.select({ anonymizedAt: patient.anonymizedAt, careStatus: patient.careStatus }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (target?.anonymizedAt) return res.status(409).json({ success: false, code: "PATIENT_ACCOUNT_DELETED", message: "Ce patient a supprimé son compte : aucune nouvelle ordonnance ne peut lui être prescrite." });
    if (target && leavesCare(target.careStatus)) return res.status(409).json({ success: false, code: "PATIENT_NOT_IN_CARE", message: notInCareMessage });
    const body = req.body;
    if (!(await checkDiagnosis(body.diagnosisId, access.patientId, access.etablissementId))) {
      return res.status(400).json({ success: false, message: "Le diagnostic choisi n'appartient pas au dossier de ce patient." });
    }
    const actor = res.locals.user!.id;
    const prescriptionId = randomUUID();
    const report = await checkPrescriptionSafety({ patientId: access.patientId, medicationIds: body.items.map((item) => item.medicationId) });
    const itemValues = body.items.map((item) => ({
      id: randomUUID(), prescriptionId, lineageId: randomUUID(), version: 1, medicationId: item.medicationId,
      doseQuantity: item.doseQuantity, doseUnit: item.doseUnit, schedule: normalizeSchedule(item.schedule),
      instructions: item.instructions || null, createdByUserId: actor,
    }));

    // Brouillon : aucune prise, invisible du patient ; le contrôle de sécurité est indicatif et deviendra bloquant à la validation.
    if (body.asDraft) {
      const blocking = blockingUnknownMedications(report.unknownMedicationIds, []);
      if (blocking.length) return res.status(400).json({ success: false, message: "Un médicament de l'ordonnance est introuvable ou archivé dans le catalogue.", unknownMedicationIds: blocking });
      await db.batch([
        db.insert(prescription).values({
          id: prescriptionId, patientId: access.patientId, doctorId: access.doctorId, etablissementId: access.etablissementId, status: "DRAFT",
          diagnosisId: body.diagnosisId ?? null, startDate: body.startDate, endDate: body.endDate ?? null,
          instructions: body.instructions || null, treatmentLine: body.treatmentLine ?? null, createdByUserId: actor,
        }),
        db.insert(prescriptionItem).values(itemValues),
        audit(access.patientId, actor, "CREATE_DRAFT", prescriptionId, access.etablissementId),
      ]);
      return res.status(201).json({ success: true, message: "Brouillon enregistré. Il n'est pas visible du patient tant qu'il n'est pas validé.", prescriptionId, safety: report });
    }

    // Ligne thérapeutique ARV : obligatoire avec un ARV, cause exigée si elle change (F07).
    const lineDecision = decideTreatmentLine({
      containsArv: (await arvMedicationIds(body.items.map((item) => item.medicationId))).size > 0,
      requestedLine: body.treatmentLine, currentLine: await currentArvLine(access.patientId), change: body.lineChange,
    });
    if (!lineDecision.ok) return res.status(400).json({ success: false, code: lineDecision.code, message: lineDecision.message });
    const decision = safetyGate(res, report, body.safetyOverride);
    if (!decision) return;

    const now = new Date();
    const statements: BatchItem<"pg">[] = [
      db.insert(prescription).values({
        id: prescriptionId, patientId: access.patientId, doctorId: access.doctorId, etablissementId: access.etablissementId,
        diagnosisId: body.diagnosisId ?? null, startDate: body.startDate, endDate: body.endDate ?? null,
        instructions: body.instructions || null, treatmentLine: lineDecision.line, createdByUserId: actor,
        number: nextNumber, validatedAt: now, validatedByUserId: actor,
      }),
      db.insert(prescriptionItem).values(itemValues),
      audit(access.patientId, actor, "CREATE", prescriptionId, access.etablissementId),
    ];
    if (decision.overrideToRecord) {
      statements.push(db.insert(prescriptionSafetyOverride).values({ id: randomUUID(), prescriptionId, doctorId: access.doctorId, ...decision.overrideToRecord }));
    }
    if (lineDecision.record) {
      statements.push(lineRecordStatement(lineDecision.record, { patientId: access.patientId, etablissementId: access.etablissementId, prescriptionId, userId: actor }));
    }
    await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
    const doses = await syncPrescriptionDosesSafely(prescriptionId);
    // Le traitement a changé : réanalyser ce que le patient prend en plus.
    await evaluateInteractionAlertSafely(access.patientId);
    return res.status(201).json({ success: true, message: "Ordonnance validée et enregistrée.", prescriptionId, safety: report, doses });
  } catch (error) {
    return fail(res, "Impossible d'enregistrer l'ordonnance.", error);
  }
};

const loadEditablePrescription = async (prescriptionId: string, patientId: string, etablissementId: string) => {
  const [row] = await db.select().from(prescription)
    .where(and(eq(prescription.id, prescriptionId), eq(prescription.patientId, patientId), eq(prescription.etablissementId, etablissementId))).limit(1);
  return row ?? null;
};

export const updatePrescription = async (req: Request<Params, {}, PrescriptionBody>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const current = await loadEditablePrescription(req.params.prescriptionId, access.patientId, access.etablissementId);
    if (!current) return res.status(404).json(prescriptionNotFound);
    if (!isEditable(current.status)) {
      return res.status(409).json({ success: false, message: "Une ordonnance terminée ou arrêtée ne peut plus être modifiée. Renouvelez-la ou créez une nouvelle ordonnance." });
    }
    const isDraft = current.status === "DRAFT";
    const body = req.body;
    if (!(await checkDiagnosis(body.diagnosisId, access.patientId, access.etablissementId))) {
      return res.status(400).json({ success: false, message: "Le diagnostic choisi n'appartient pas au dossier de ce patient." });
    }

    const currentLines = (await db.select().from(prescriptionItem)
      .where(and(eq(prescriptionItem.prescriptionId, current.id), isNull(prescriptionItem.validTo))))
      .map((line): CurrentLine => ({ ...line, schedule: line.schedule as Schedule }));
    const plan = planLineChanges(currentLines, body.items, randomUUID);
    if (!plan.ok) return res.status(400).json({ success: false, message: plan.error });

    // Le contrôle porte sur l'ordonnance telle qu'elle sera après modification, sans se compter elle-même dans les traitements en cours.
    const finalMedicationIds = [...plan.keep.map((line) => line.medicationId), ...plan.create.map((line) => line.medicationId)];
    const report = await checkPrescriptionSafety({ patientId: access.patientId, medicationIds: finalMedicationIds, excludePrescriptionId: [current.id, current.renewedFromId].filter((id): id is string => Boolean(id)) });
    const alreadyPrescribed = isDraft ? [] : currentLines.map((line) => line.medicationId);
    // Brouillon : ligne ARV et alertes vérifiées à la validation seulement.
    const lineDecision = isDraft
      ? { ok: true as const, line: body.treatmentLine ?? null, record: null }
      : decideTreatmentLine({
        containsArv: (await arvMedicationIds(finalMedicationIds)).size > 0,
        requestedLine: body.treatmentLine, currentLine: await currentArvLine(access.patientId), change: body.lineChange,
      });
    if (!lineDecision.ok) return res.status(400).json({ success: false, code: lineDecision.code, message: lineDecision.message });
    const decision = isDraft
      ? (() => { const blocking = blockingUnknownMedications(report.unknownMedicationIds, []); if (blocking.length) { res.status(400).json({ success: false, message: "Un médicament de l'ordonnance est introuvable ou archivé dans le catalogue.", unknownMedicationIds: blocking }); return null; } return { ok: true as const, overrideToRecord: null }; })()
      : safetyGate(res, report, body.safetyOverride, alreadyPrescribed);
    if (!decision) return;

    const actor = res.locals.user!.id;
    const now = new Date();
    const statements: BatchItem<"pg">[] = [
      db.update(prescription).set({
        diagnosisId: body.diagnosisId ?? null, startDate: body.startDate, endDate: body.endDate ?? null,
        instructions: body.instructions || null, treatmentLine: lineDecision.line, updatedAt: now,
      }).where(eq(prescription.id, current.id)),
      audit(access.patientId, actor, isDraft ? "UPDATE_DRAFT" : "UPDATE", current.id, access.etablissementId),
    ];
    // Fermer avant de créer : l'index unique n'autorise qu'une version en vigueur par ligne.
    if (plan.close.length) {
      statements.push(db.update(prescriptionItem).set({ validTo: now }).where(inArray(prescriptionItem.id, plan.close.map((line) => line.id))));
    }
    if (plan.create.length) {
      statements.push(db.insert(prescriptionItem).values(plan.create.map((line) => ({
        id: randomUUID(), prescriptionId: current.id, lineageId: line.lineageId, version: line.version, medicationId: line.medicationId,
        doseQuantity: line.doseQuantity, doseUnit: line.doseUnit, schedule: line.schedule, instructions: line.instructions || null,
        validFrom: now, createdByUserId: actor,
      }))));
    }
    if (decision.overrideToRecord) {
      statements.push(db.insert(prescriptionSafetyOverride).values({ id: randomUUID(), prescriptionId: current.id, doctorId: access.doctorId, ...decision.overrideToRecord }));
    }
    if (lineDecision.record) {
      statements.push(lineRecordStatement(lineDecision.record, { patientId: access.patientId, etablissementId: access.etablissementId, prescriptionId: current.id, userId: actor }));
    }
    await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
    if (isDraft) return res.status(200).json({ success: true, message: "Brouillon modifié.", changes: { kept: plan.keep.length, closed: plan.close.length, created: plan.create.length }, safety: report });
    const doses = await syncPrescriptionDosesSafely(current.id);
    // Le traitement a changé : réanalyser ce que le patient prend en plus.
    await evaluateInteractionAlertSafely(access.patientId);
    return res.status(200).json({
      success: true, message: "Ordonnance modifiée.", doses,
      changes: { kept: plan.keep.length, closed: plan.close.length, created: plan.create.length },
      safety: report,
    });
  } catch (error) {
    return fail(res, "Impossible de modifier l'ordonnance.", error);
  }
};

export const updatePrescriptionStatus = async (req: Request<Params, {}, { status: "ACTIVE" | "PAUSED" | "CANCELLED"; reason?: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const current = await loadEditablePrescription(req.params.prescriptionId, access.patientId, access.etablissementId);
    if (!current) return res.status(404).json(prescriptionNotFound);
    if (!(STATUS_TRANSITIONS[current.status] ?? []).includes(req.body.status)) {
      return res.status(409).json({ success: false, message: current.status === "DRAFT" ? "Un brouillon s'active par la validation, pas par un changement de statut." : `Passage de ${current.status} à ${req.body.status} impossible.` });
    }
    if (req.body.status === "ACTIVE") {
      const [target] = await db.select({ careStatus: patient.careStatus }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
      if (target && leavesCare(target.careStatus)) return res.status(409).json({ success: false, code: "PATIENT_NOT_IN_CARE", message: notInCareMessage });
    }
    const actions = { ACTIVE: "RESUME", PAUSED: "PAUSE", CANCELLED: current.status === "DRAFT" ? "DISCARD_DRAFT" : "CANCEL" } as const;
    await db.batch([
      db.update(prescription).set({ status: req.body.status, statusReason: req.body.reason || null, updatedAt: new Date() }).where(eq(prescription.id, current.id)),
      audit(access.patientId, res.locals.user!.id, actions[req.body.status], current.id, access.etablissementId),
    ]);
    const doses = await syncPrescriptionDosesSafely(current.id);
    // Le traitement a changé : réanalyser ce que le patient prend en plus.
    await evaluateInteractionAlertSafely(access.patientId);
    const messages = { ACTIVE: "Traitement repris.", PAUSED: "Traitement mis en pause.", CANCELLED: current.status === "DRAFT" ? "Brouillon abandonné." : "Traitement arrêté." } as const;
    return res.status(200).json({ success: true, message: messages[req.body.status], doses });
  } catch (error) {
    return fail(res, "Impossible de changer le statut de l'ordonnance.", error);
  }
};

const loadCurrentItems = (prescriptionId: string) => db.select().from(prescriptionItem)
  .where(and(eq(prescriptionItem.prescriptionId, prescriptionId), isNull(prescriptionItem.validTo))).orderBy(prescriptionItem.createdAt);

/**
 * Validation d'un brouillon par le médecin traitant (P2.8) : numéro, signature (qui, quand), contrôle de sécurité bloquant,
 * ligne ARV enregistrée, prises planifiées. Un renouvellement termine l'ordonnance d'origine au début de la nouvelle.
 */
export const validatePrescription = async (req: Request<Params, {}, ValidatePrescriptionInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const current = await loadEditablePrescription(req.params.prescriptionId, access.patientId, access.etablissementId);
    if (!current) return res.status(404).json(prescriptionNotFound);
    if (current.status !== "DRAFT") return res.status(409).json({ success: false, message: "Seul un brouillon peut être validé." });
    const [target] = await db.select({ anonymizedAt: patient.anonymizedAt, careStatus: patient.careStatus }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (target?.anonymizedAt) return res.status(409).json({ success: false, code: "PATIENT_ACCOUNT_DELETED", message: "Ce patient a supprimé son compte." });
    if (target && leavesCare(target.careStatus)) return res.status(409).json({ success: false, code: "PATIENT_NOT_IN_CARE", message: notInCareMessage });
    if (!(await checkDiagnosis(current.diagnosisId, access.patientId, access.etablissementId))) {
      return res.status(400).json({ success: false, message: "Le diagnostic associé n'appartient plus au dossier de ce patient : modifiez le brouillon." });
    }
    const items = await loadCurrentItems(current.id);
    if (!items.length) return res.status(400).json({ success: false, message: "Le brouillon ne contient aucun médicament." });
    const medicationIds = items.map((item) => item.medicationId);
    const [source] = current.renewedFromId
      ? await db.select({ id: prescription.id, status: prescription.status, endDate: prescription.endDate }).from(prescription).where(eq(prescription.id, current.renewedFromId)).limit(1)
      : [];

    const lineDecision = decideTreatmentLine({
      containsArv: (await arvMedicationIds(medicationIds)).size > 0,
      requestedLine: current.treatmentLine, currentLine: await currentArvLine(access.patientId), change: req.body.lineChange,
    });
    if (!lineDecision.ok) return res.status(400).json({ success: false, code: lineDecision.code, message: lineDecision.message });
    // L'ordonnance renouvelée va s'arrêter : ses médicaments ne comptent pas comme un doublon du renouvellement.
    const report = await checkPrescriptionSafety({ patientId: access.patientId, medicationIds, excludePrescriptionId: [current.id, source?.id].filter((id): id is string => Boolean(id)) });
    const decision = safetyGate(res, report, req.body.safetyOverride);
    if (!decision) return;

    const actor = res.locals.user!.id;
    const now = new Date();
    const statements: BatchItem<"pg">[] = [
      db.update(prescription).set({ status: "ACTIVE", number: nextNumber, validatedAt: now, validatedByUserId: actor, treatmentLine: lineDecision.line, updatedAt: now })
        .where(and(eq(prescription.id, current.id), eq(prescription.status, "DRAFT"))),
      audit(access.patientId, actor, "VALIDATE", current.id, access.etablissementId),
    ];
    if (decision.overrideToRecord) statements.push(db.insert(prescriptionSafetyOverride).values({ id: randomUUID(), prescriptionId: current.id, doctorId: access.doctorId, ...decision.overrideToRecord }));
    if (lineDecision.record) statements.push(lineRecordStatement(lineDecision.record, { patientId: access.patientId, etablissementId: access.etablissementId, prescriptionId: current.id, userId: actor }));
    const closure = source ? sourceClosure(source, current.startDate, today()) : { kind: "NONE" as const };
    const renewedBy = sql<string>`'Renouvelée par l''ordonnance ' || (SELECT ${prescription.number} FROM ${prescription} WHERE ${prescription.id} = ${current.id})`;
    if (source && closure.kind === "COMPLETE_NOW") {
      statements.push(db.update(prescription).set({ status: "COMPLETED", statusReason: renewedBy, updatedAt: now }).where(and(eq(prescription.id, source.id), inArray(prescription.status, ["ACTIVE", "PAUSED"]))));
    } else if (source && closure.kind === "END_ON") {
      statements.push(db.update(prescription).set({ endDate: closure.endDate, statusReason: renewedBy, updatedAt: now }).where(and(eq(prescription.id, source.id), inArray(prescription.status, ["ACTIVE", "PAUSED"]))));
    }
    if (source && closure.kind !== "NONE") statements.push(audit(access.patientId, actor, "RENEWED", source.id, access.etablissementId));
    await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);

    const doses = await syncPrescriptionDosesSafely(current.id);
    if (source) await syncPrescriptionDosesSafely(source.id);
    await evaluateInteractionAlertSafely(access.patientId);
    const [validated] = await db.select({ number: prescription.number }).from(prescription).where(eq(prescription.id, current.id)).limit(1);
    const sourceNote = closure.kind === "COMPLETE_NOW" ? " L'ordonnance d'origine est terminée." : closure.kind === "END_ON" ? ` L'ordonnance d'origine se terminera le ${closure.endDate}.` : "";
    return res.status(200).json({ success: true, message: `Ordonnance ${validated?.number ?? ""} validée.${sourceNote}`, number: validated?.number ?? null, safety: report, doses });
  } catch (error) {
    return fail(res, "Impossible de valider l'ordonnance.", error);
  }
};

/**
 * Renouvellement : crée un brouillon prérempli (mêmes lignes, même durée), que le médecin relit puis valide.
 * Les médicaments archivés depuis sont signalés et ne sont pas repris.
 */
export const renewPrescription = async (req: Request<Params>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const source = await loadEditablePrescription(req.params.prescriptionId, access.patientId, access.etablissementId);
    if (!source) return res.status(404).json(prescriptionNotFound);
    if (!canRenew(source.status, source.validatedAt)) return res.status(409).json({ success: false, message: "Seule une ordonnance validée, en cours ou terminée, peut être renouvelée." });
    const [target] = await db.select({ anonymizedAt: patient.anonymizedAt, careStatus: patient.careStatus }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (target?.anonymizedAt) return res.status(409).json({ success: false, code: "PATIENT_ACCOUNT_DELETED", message: "Ce patient a supprimé son compte." });
    if (target && leavesCare(target.careStatus)) return res.status(409).json({ success: false, code: "PATIENT_NOT_IN_CARE", message: notInCareMessage });
    const [pending] = await db.select({ id: prescription.id }).from(prescription).where(and(eq(prescription.renewedFromId, source.id), eq(prescription.status, "DRAFT"))).limit(1);
    if (pending) return res.status(409).json({ success: false, code: "RENEWAL_DRAFT_EXISTS", message: "Un renouvellement de cette ordonnance est déjà en brouillon.", prescriptionId: pending.id });

    const items = await loadCurrentItems(source.id);
    const meds = items.length ? await db.select({ id: medication.id, status: medication.status, brandName: medication.brandName }).from(medication).where(inArray(medication.id, items.map((item) => item.medicationId))) : [];
    const activeIds = new Set(meds.filter((med) => med.status === "ACTIVE").map((med) => med.id));
    const kept = items.filter((item) => activeIds.has(item.medicationId));
    const skipped = meds.filter((med) => !activeIds.has(med.id)).map((med) => med.brandName);
    if (!kept.length) return res.status(409).json({ success: false, message: "Tous les médicaments de cette ordonnance sont archivés : créez une nouvelle ordonnance.", skipped });

    const actor = res.locals.user!.id;
    const draftId = randomUUID();
    const dates = renewalDates(source, today());
    await db.batch([
      db.insert(prescription).values({
        id: draftId, patientId: access.patientId, doctorId: access.doctorId, etablissementId: access.etablissementId, status: "DRAFT",
        diagnosisId: source.diagnosisId, startDate: dates.startDate, endDate: dates.endDate, instructions: source.instructions,
        treatmentLine: source.treatmentLine, renewedFromId: source.id, createdByUserId: actor,
      }),
      db.insert(prescriptionItem).values(kept.map((item) => ({
        id: randomUUID(), prescriptionId: draftId, lineageId: randomUUID(), version: 1, medicationId: item.medicationId,
        doseQuantity: item.doseQuantity, doseUnit: item.doseUnit, schedule: item.schedule, instructions: item.instructions, createdByUserId: actor,
      }))),
      audit(access.patientId, actor, "RENEW_DRAFT", draftId, access.etablissementId),
    ]);
    return res.status(201).json({
      success: true, prescriptionId: draftId, skipped,
      message: skipped.length ? `Brouillon de renouvellement créé. Non repris car archivé(s) : ${skipped.join(", ")}.` : "Brouillon de renouvellement créé : relisez-le puis validez-le.",
    });
  } catch (error) {
    return fail(res, "Impossible de renouveler l'ordonnance.", error);
  }
};

/** Données de l'ordonnance imprimable (validée uniquement) : établissement, prescripteur, patient, lignes. Chaque impression est tracée. */
export const getPrintablePrescription = async (req: Request<Params>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const current = await loadEditablePrescription(req.params.prescriptionId, access.patientId, access.etablissementId);
    if (!current) return res.status(404).json(prescriptionNotFound);
    if (!current.validatedAt || !current.number) return res.status(409).json({ success: false, message: "Un brouillon ne peut pas être imprimé : validez-le d'abord." });
    const [hospital] = await db.select({ name: etablissement.name, address: etablissement.address, city: etablissement.city, phone: etablissement.phone, email: etablissement.email }).from(etablissement).where(eq(etablissement.id, current.etablissementId)).limit(1);
    const [prescriber] = await db.select({ name: user.name, specialty: doctor.specialty, department: doctor.department, professionalId: doctor.professionalId })
      .from(user).leftJoin(doctor, eq(doctor.userId, user.id)).where(eq(user.id, current.validatedByUserId!)).limit(1);
    const [person] = await db.select({ name: user.name, dateOfBirth: patient.dateOfBirth, gender: patient.gender, code: patient.code, fileNumber: patient.fileNumber })
      .from(patient).innerJoin(user, eq(patient.userId, user.id)).where(eq(patient.id, access.patientId)).limit(1);
    const [diagnosis] = current.diagnosisId ? await db.select({ name: patientDiagnosis.name, code: patientDiagnosis.code }).from(patientDiagnosis).where(eq(patientDiagnosis.id, current.diagnosisId)).limit(1) : [];
    const items = await db.select({ item: prescriptionItem, medication: { brandName: medication.brandName, inn: medication.inn, dosage: medication.dosage, form: medication.form, route: medication.route } })
      .from(prescriptionItem).innerJoin(medication, eq(prescriptionItem.medicationId, medication.id))
      .where(and(eq(prescriptionItem.prescriptionId, current.id), isNull(prescriptionItem.validTo))).orderBy(prescriptionItem.createdAt);
    await recordAudit({ actorUserId: res.locals.user!.id, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "PRINT", entityType: "PRESCRIPTION", entityId: current.id });
    return res.status(200).json({
      success: true,
      prescription: { number: current.number, status: current.status, validatedAt: current.validatedAt, startDate: current.startDate, endDate: current.endDate, instructions: current.instructions, treatmentLine: current.treatmentLine },
      etablissement: hospital ?? null, prescriber: prescriber ?? null, patient: person ?? null, diagnosis: diagnosis ?? null,
      items: items.map(({ item, medication: med }) => ({ ...med, doseQuantity: item.doseQuantity, quantityInWords: quantityInWords(item.doseQuantity), doseUnit: item.doseUnit, schedule: item.schedule, instructions: item.instructions })),
    });
  } catch (error) {
    return fail(res, "Impossible de préparer l'ordonnance à imprimer.", error);
  }
};
