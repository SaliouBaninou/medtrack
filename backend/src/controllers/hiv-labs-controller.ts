import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../db/index.js";
import { hivLabResult, patient, user } from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { auditPatientRead } from "../services/audit.js";
import { arvStartDates, evaluateLabAlerts, summarizeLabs, today } from "../services/hiv-labs.js";
import { loadPatientAccess } from "../services/patient-access.js";
import type { HivLabInput, HivLabRetractInput } from "../zod-schema/monitoring.js";

const retractor = alias(user, "retractor");

type Locals = Partial<AuthenticatedLocals>;
const notFound = { success: false, message: "Patient introuvable ou non suivi par vous." };
const fail = (res: Response, message: string, error: unknown) => {
  console.error(message, error);
  return res.status(500).json({ success: false, message });
};

/** Charges virales et CD4 du patient, avec le résumé (statut, échec suspecté, prochaine charge virale conseillée). */
export const listHivLabs = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "HIV_LABS");
    // Le patient ne voit pas les résultats retirés ; l'équipe soignante les voit barrés, avec le motif.
    const results = await db.select({ result: hivLabResult, enteredBy: user.name, retractedBy: retractor.name }).from(hivLabResult)
      .innerJoin(user, eq(hivLabResult.createdByUserId, user.id))
      .leftJoin(retractor, eq(hivLabResult.retractedByUserId, retractor.id))
      .where(and(eq(hivLabResult.patientId, access.patientId), access.etablissementFilter ? eq(hivLabResult.etablissementId, access.etablissementFilter) : undefined,
        access.as === "patient" ? isNull(hivLabResult.retractedAt) : undefined))
      .orderBy(desc(hivLabResult.sampledOn), desc(hivLabResult.createdAt));
    const arvStartedOn = (await arvStartDates([access.patientId])).get(access.patientId) ?? null;
    return res.status(200).json({
      success: true,
      results: results.map(({ result, enteredBy, retractedBy }) => ({ ...result, enteredBy, retractedBy })),
      arvStartedOn,
      summary: summarizeLabs(results.filter(({ result }) => !result.retractedAt).map(({ result }) => result), arvStartedOn, today()),
    });
  } catch (error) {
    return fail(res, "Impossible de charger les résultats biologiques.", error);
  }
};

export const createHivLab = async (req: Request<{ patientId: string }, {}, HivLabInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const [target] = await db.select({ anonymizedAt: patient.anonymizedAt }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    if (target?.anonymizedAt) return res.status(409).json({ success: false, code: "PATIENT_ACCOUNT_DELETED", message: "Ce patient a supprimé son compte." });
    const body = req.body;
    const id = randomUUID();
    await db.insert(hivLabResult).values({
      id, patientId: access.patientId, etablissementId: access.etablissementId, type: body.type,
      value: body.belowDetection ? null : body.value!, belowDetection: body.belowDetection, detectionLimit: body.belowDetection ? body.detectionLimit ?? null : null,
      sampledOn: body.sampledOn, laboratory: body.laboratory || null, notes: body.notes || null, createdByUserId: res.locals.user!.id,
    });
    let alerts: unknown[] = [];
    try { alerts = await evaluateLabAlerts(access.patientId); } catch (error) { console.error("Évaluation des alertes biologiques impossible.", error); }
    return res.status(201).json({ success: true, message: "Résultat enregistré.", resultId: id, alerts });
  } catch (error) {
    return fail(res, "Impossible d'enregistrer le résultat.", error);
  }
};

/** Retirer un résultat saisi par erreur : il reste visible (barré) pour l'équipe, ne compte plus, et les alertes sont réévaluées. */
export const retractHivLab = async (req: Request<{ patientId: string; resultId: string }, {}, HivLabRetractInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const [result] = await db.select({ id: hivLabResult.id, retractedAt: hivLabResult.retractedAt }).from(hivLabResult)
      .where(and(eq(hivLabResult.id, req.params.resultId), eq(hivLabResult.patientId, access.patientId), eq(hivLabResult.etablissementId, access.etablissementId))).limit(1);
    if (!result) return res.status(404).json({ success: false, message: "Résultat introuvable." });
    if (result.retractedAt) return res.status(409).json({ success: false, message: "Ce résultat a déjà été retiré." });
    await db.update(hivLabResult).set({ retractedAt: new Date(), retractedByUserId: res.locals.user!.id, retractionReason: req.body.reason })
      .where(and(eq(hivLabResult.id, result.id), isNull(hivLabResult.retractedAt)));
    let alerts: unknown[] = [];
    try { alerts = await evaluateLabAlerts(access.patientId); } catch (error) { console.error("Évaluation des alertes biologiques impossible.", error); }
    return res.status(200).json({ success: true, message: "Résultat retiré.", alerts });
  } catch (error) {
    return fail(res, "Impossible de retirer le résultat.", error);
  }
};
