import type { Request, Response } from "express";
import { and, desc, eq, gt, inArray, ne } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "../db/index.js";
import { alert, alertEvent, appointment, patient, patientCareStatusEvent, prescription, session, user } from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { auditPatientRead, auditStatement } from "../services/audit.js";
import { FILE_NUMBER_PATTERN, leavesCare, normalizeFileNumber, validateStatusChange } from "../services/care-status.rules.js";
import { ltfuSuggestionsFor } from "../services/care-status.js";
import { syncPrescriptionDosesSafely } from "../services/dose-generation.js";
import { today } from "../services/hiv-labs.js";
import { loadPatientAccess } from "../services/patient-access.js";
import type { CareStatusInput, FileNumberInput } from "../zod-schema/care-status.js";

/**
 * Identifiant et statut de suivi (P2.7).
 * - Lecture : médecin traitant, stagiaire affecté, psychologue relié (pas le patient : « perdu de vue » ne lui est pas affiché).
 * - Écriture : médecin traitant uniquement, avec date et motif ; l'historique est conservé.
 * - Sortie du suivi (transfert, arrêt, décès) : prises futures et rendez-vous futurs arrêtés ; décès : accès à l'application suspendu.
 */

type Locals = Partial<AuthenticatedLocals>;
const notFound = { success: false, message: "Patient introuvable ou non suivi par vous." };
const fail = (res: Response, message: string, error: unknown) => { console.error(message, error); return res.status(500).json({ success: false, message }); };
/** Marque des suspensions posées par un décès : seules celles-ci sont levées par la correction (jamais une suspension de l'administrateur). */
export const DECEASED_BAN_REASON = "DECEASED";
const STATUS_LABELS = { ACTIVE: "suivi actif", TRANSFERRED_OUT: "transféré", LOST_TO_FOLLOW_UP: "perdu de vue", STOPPED: "arrêt du suivi", DECEASED: "décédé" } as const;
const isUniqueViolation = (error: unknown): boolean => {
  const candidate = error as { code?: unknown; cause?: unknown } | null;
  return candidate?.code === "23505" || (candidate?.cause ? isUniqueViolation(candidate.cause) : false);
};

export const getCareStatus = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor", "intern", "psychologist"]);
    if (!access.allowed || access.as === "patient") return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "CARE_STATUS");
    const [current] = await db.select({ code: patient.code, fileNumber: patient.fileNumber, careStatus: patient.careStatus, careStatusSince: patient.careStatusSince }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (!current) return res.status(404).json(notFound);
    const events = await db.select({ event: patientCareStatusEvent, actorName: user.name }).from(patientCareStatusEvent)
      .innerJoin(user, eq(patientCareStatusEvent.actorUserId, user.id))
      .where(and(eq(patientCareStatusEvent.patientId, access.patientId), eq(patientCareStatusEvent.etablissementId, access.etablissementId)))
      .orderBy(desc(patientCareStatusEvent.createdAt));
    const suggestion = (await ltfuSuggestionsFor([{ id: access.patientId, careStatus: current.careStatus }])).get(access.patientId) ?? null;
    return res.status(200).json({ success: true, ...current, history: events.map(({ event, actorName }) => ({ ...event, actorName })), ltfuSuggestion: suggestion });
  } catch (error) {
    return fail(res, "Impossible de charger le statut de suivi.", error);
  }
};

export const setCareStatus = async (req: Request<{ patientId: string }, {}, CareStatusInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const [target] = await db.select({ userId: patient.userId, dateOfBirth: patient.dateOfBirth, anonymizedAt: patient.anonymizedAt, careStatus: patient.careStatus, careStatusSince: patient.careStatusSince })
      .from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (!target) return res.status(404).json(notFound);
    if (target.anonymizedAt) return res.status(409).json({ success: false, message: "Ce patient a supprimé son compte." });
    const body = req.body;
    const details = body.details?.trim() || null;
    const invalid = validateStatusChange({ current: target.careStatus, currentSince: target.careStatusSince, next: body.status, effectiveOn: body.effectiveOn, details, correction: body.correction }, today(), target.dateOfBirth);
    if (invalid) return res.status(400).json({ success: false, message: invalid });

    const now = new Date();
    const actor = res.locals.user!.id;
    const statements: BatchItem<"pg">[] = [
      db.insert(patientCareStatusEvent).values({ patientId: access.patientId, etablissementId: access.etablissementId, previousStatus: target.careStatus, status: body.status, effectiveOn: body.effectiveOn, reason: body.reason, details, correction: body.correction, actorUserId: actor }),
      // Garde sur l'ancien statut : deux changements simultanés ne s'écrasent pas.
      db.update(patient).set({ careStatus: body.status, careStatusSince: body.effectiveOn, updated_at: now }).where(and(eq(patient.id, access.patientId), eq(patient.careStatus, target.careStatus))),
      auditStatement({ actorUserId: actor, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: body.correction ? "CORRECT" : "UPDATE", entityType: "CARE_STATUS", entityId: access.patientId, metadata: { from: target.careStatus, to: body.status, effectiveOn: body.effectiveOn } }),
    ];
    if (leavesCare(body.status)) {
      // Les alertes encore ouvertes n'appellent plus d'action : clôturées avec une note, elles restent dans l'historique.
      const openAlerts = await db.select({ id: alert.id }).from(alert).where(and(eq(alert.patientId, access.patientId), ne(alert.status, "RESOLVED")));
      if (openAlerts.length) {
        const note = `Patient sorti du suivi (${STATUS_LABELS[body.status]}).`;
        statements.push(db.update(alert).set({ status: "RESOLVED", resolvedAt: now, resolvedByUserId: actor, resolutionNote: note, updatedAt: now }).where(and(inArray(alert.id, openAlerts.map((row) => row.id)), ne(alert.status, "RESOLVED"))));
        statements.push(db.insert(alertEvent).values(openAlerts.map((row) => ({ alertId: row.id, action: "AUTO_RESOLVED", actorUserId: actor, note }))));
      }
      statements.push(db.update(appointment).set({ status: "CANCELLED", statusNote: `Fin du suivi (${STATUS_LABELS[body.status]}).`, statusChangedAt: now, statusChangedByUserId: actor, updatedAt: now })
        .where(and(eq(appointment.patientId, access.patientId), eq(appointment.status, "SCHEDULED"), gt(appointment.scheduledAt, now))));
    }
    if (body.status === "DECEASED") {
      // Plus personne ne doit recevoir de rappel ni se connecter à ce compte ; une suspension déjà posée par l'administrateur est conservée.
      statements.push(db.update(user).set({ banned: true, banReason: DECEASED_BAN_REASON, banExpires: null }).where(and(eq(user.id, target.userId), eq(user.banned, false))));
      statements.push(db.delete(session).where(eq(session.userId, target.userId)));
    }
    if (target.careStatus === "DECEASED") {
      statements.push(db.update(user).set({ banned: false, banReason: null, banExpires: null }).where(and(eq(user.id, target.userId), eq(user.banReason, DECEASED_BAN_REASON))));
    }
    await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);

    // Prises futures : annulées en sortie de suivi, rétablies au retour (le job rattrape un échec éventuel).
    const prescriptions = await db.select({ id: prescription.id }).from(prescription).where(and(eq(prescription.patientId, access.patientId), eq(prescription.status, "ACTIVE")));
    for (const item of prescriptions) await syncPrescriptionDosesSafely(item.id);

    const effects = leavesCare(body.status)
      ? ` Les prises et rendez-vous futurs sont arrêtés, les alertes ouvertes clôturées${body.status === "DECEASED" ? " et l'accès à l'application est suspendu" : ""}.`
      : leavesCare(target.careStatus) ? " Les prises des ordonnances actives sont de nouveau planifiées ; les rendez-vous annulés sont à replanifier." : "";
    return res.status(200).json({ success: true, message: `Statut mis à jour : ${STATUS_LABELS[body.status]}.${effects}` });
  } catch (error) {
    return fail(res, "Impossible de modifier le statut de suivi.", error);
  }
};

export const setFileNumber = async (req: Request<{ patientId: string }, {}, FileNumberInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const fileNumber = normalizeFileNumber(req.body.fileNumber);
    if (fileNumber && !FILE_NUMBER_PATTERN.test(fileNumber)) return res.status(400).json({ success: false, message: "Le numéro de dossier ne peut contenir que des lettres, chiffres, espaces et . / _ -" });
    const [current] = await db.select({ fileNumber: patient.fileNumber, anonymizedAt: patient.anonymizedAt }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (!current) return res.status(404).json(notFound);
    if (current.anonymizedAt) return res.status(409).json({ success: false, message: "Ce patient a supprimé son compte." });
    if (current.fileNumber === fileNumber) return res.status(400).json({ success: false, code: "NO_CHANGE", message: "Aucune modification." });
    if (current.fileNumber && !req.body.reason) return res.status(400).json({ success: false, code: "REASON_REQUIRED", message: "Indiquez le motif de la modification du numéro de dossier." });
    const actor = res.locals.user!.id;
    await db.batch([
      db.update(patient).set({ fileNumber, updated_at: new Date() }).where(eq(patient.id, access.patientId)),
      auditStatement({ actorUserId: actor, actorRole: res.locals.user!.role ?? null, patientId: access.patientId, etablissementId: access.etablissementId, action: "UPDATE", entityType: "PATIENT_FILE_NUMBER", entityId: access.patientId, reason: req.body.reason ?? null, metadata: { previous: current.fileNumber, next: fileNumber } }),
    ]);
    return res.status(200).json({ success: true, message: fileNumber ? "Numéro de dossier enregistré." : "Numéro de dossier retiré." });
  } catch (error) {
    if (isUniqueViolation(error)) return res.status(409).json({ success: false, message: "Ce numéro de dossier est déjà attribué à un autre patient de l'établissement." });
    return fail(res, "Impossible d'enregistrer le numéro de dossier.", error);
  }
};
