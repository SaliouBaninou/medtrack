import type { Request, Response } from "express";
import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "../db/index.js";
import { auditPatientRead } from "../services/audit.js";
import { doseEvent, doseEventReason, medication, patient, prescription, prescriptionItem, scheduledDose } from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { addDays, DEFAULT_TIME_ZONE, DOSE_LATE_TOLERANCE_MINUTES, isValidTimeZone, localDateOf } from "../services/dose-schedule.js";
import { evaluatePatientAlertsSafely } from "../services/alerts.js";
import { syncPrescriptionDosesSafely } from "../services/dose-generation.js";
import { decideResponse, SNOOZE_LIMIT, SNOOZE_MINUTES, type DoseStatus } from "../services/dose-response.rules.js";
import { loadPatientAccess } from "../services/patient-access.js";
import { MAX_PLANNING_DAYS, type DosePlanningQuery, type DoseResponseInput } from "../zod-schema/doses.js";

type Locals = Partial<AuthenticatedLocals> & { validatedQuery?: DosePlanningQuery };

/**
 * Planning des prises d'un patient (API du mobile, F08/F10), lisible aussi par le médecin qui le suit et le stagiaire affecté.
 * Les heures sont rendues en UTC (`scheduledAt`) et en heure locale du patient (`localDate`, `localTime`).
 */
export const getDosePlanning = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json({ success: false, message: "Patient introuvable ou non suivi par vous." });
    void auditPatientRead(access, res.locals.user, "DOSE_PLANNING");

    const [profile] = await db.select({ timeZone: patient.timeZone }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    const timeZone = profile && isValidTimeZone(profile.timeZone) ? profile.timeZone : DEFAULT_TIME_ZONE;
    const now = new Date();
    const today = localDateOf(now, timeZone);
    const query = res.locals.validatedQuery!;
    const from = query.from ?? (query.to ? addDays(query.to, -13) : addDays(today, -1));
    const to = query.to ?? addDays(from, 14);
    if (to < from || addDays(from, MAX_PLANNING_DAYS) <= to) {
      return res.status(400).json({ success: false, message: `La période doit couvrir ${MAX_PLANNING_DAYS} jours au maximum.` });
    }

    const rows = await db.select({
      dose: scheduledDose,
      item: { doseQuantity: prescriptionItem.doseQuantity, doseUnit: prescriptionItem.doseUnit, instructions: prescriptionItem.instructions },
      medication: { id: medication.id, brandName: medication.brandName, inn: medication.inn, dosage: medication.dosage, form: medication.form, route: medication.route },
    }).from(scheduledDose)
      .innerJoin(prescriptionItem, eq(scheduledDose.prescriptionItemId, prescriptionItem.id))
      .innerJoin(medication, eq(scheduledDose.medicationId, medication.id))
      .where(and(
        eq(scheduledDose.patientId, access.patientId),
        access.etablissementFilter ? eq(scheduledDose.etablissementId, access.etablissementFilter) : undefined,
        gte(scheduledDose.localDate, from),
        lte(scheduledDose.localDate, to),
        query.includeCancelled ? undefined : ne(scheduledDose.status, "CANCELLED"),
      ))
      .orderBy(asc(scheduledDose.scheduledAt), asc(medication.brandName));

    const notTakenIds = rows.filter((row) => row.dose.status === "NOT_TAKEN").map((row) => row.dose.id);
    const reasons = notTakenIds.length
      ? await db.select({ doseId: doseEvent.scheduledDoseId, code: doseEventReason.code, detail: doseEventReason.detail })
        .from(doseEventReason).innerJoin(doseEvent, eq(doseEventReason.doseEventId, doseEvent.id))
        .where(and(inArray(doseEvent.scheduledDoseId, notTakenIds), eq(doseEvent.resultingStatus, "NOT_TAKEN")))
      : [];

    return res.status(200).json({
      success: true,
      serverTime: now.toISOString(),
      timeZone,
      from,
      to,
      lateToleranceMinutes: DOSE_LATE_TOLERANCE_MINUTES,
      snooze: { minutes: SNOOZE_MINUTES, limit: SNOOZE_LIMIT },
      doses: rows.map(({ dose, item, medication }) => ({
        id: dose.id,
        prescriptionId: dose.prescriptionId,
        prescriptionItemId: dose.prescriptionItemId,
        scheduledAt: dose.scheduledAt,
        localDate: dose.localDate,
        localTime: dose.localTime,
        timeZone: dose.timeZone,
        responseDeadlineAt: dose.responseDeadlineAt,
        status: dose.status,
        statusChangedAt: dose.statusChangedAt,
        respondedAt: dose.respondedAt,
        delayMinutes: dose.delayMinutes,
        snoozeCount: dose.snoozeCount,
        reasons: reasons.filter((reason) => reason.doseId === dose.id).map(({ code, detail }) => ({ code, detail })),
        updatedAt: dose.updatedAt,
        doseQuantity: item.doseQuantity,
        doseUnit: item.doseUnit,
        instructions: item.instructions,
        medication,
      })),
    });
  } catch (error) {
    console.error("Impossible de charger le planning des prises.", error);
    return res.status(500).json({ success: false, message: "Impossible de charger le planning des prises." });
  }
};

type ResponseResult =
  | { eventId: string; doseId: string; ok: true; status: DoseStatus; delayMinutes: number | null; snoozeCount: number; duplicate?: true }
  | { eventId: string; doseId: string; ok: false; code: string; message: string; status?: DoseStatus };

/**
 * Réponses du patient à ses prises (F11 à F13) : « J'ai pris », « Pas pris » avec motifs, « Rappeler dans 10 min ».
 * Plusieurs réponses par appel (une alarme peut porter plusieurs médicaments), traitées dans l'ordre ;
 * chacune a son propre résultat. Un eventId déjà reçu est reconnu et ne change rien.
 */
export const recordDoseResponses = async (req: Request<{ patientId: string }, {}, { responses: DoseResponseInput[] }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient"]);
    if (!access.allowed || access.as !== "patient") return res.status(404).json({ success: false, message: "Patient introuvable." });
    const responses = req.body.responses;
    const actorUserId = res.locals.user!.id;

    const known = new Map((await db.select({ id: doseEvent.id, doseId: doseEvent.scheduledDoseId, patientId: doseEvent.patientId })
      .from(doseEvent).where(inArray(doseEvent.id, responses.map((item) => item.eventId)))).map((row) => [row.id, row]));
    const doses = new Map((await db.select({ id: scheduledDose.id, etablissementId: scheduledDose.etablissementId, status: scheduledDose.status, scheduledAt: scheduledDose.scheduledAt, snoozeCount: scheduledDose.snoozeCount, delayMinutes: scheduledDose.delayMinutes })
      .from(scheduledDose).where(and(eq(scheduledDose.patientId, access.patientId), inArray(scheduledDose.id, [...new Set(responses.map((item) => item.doseId))])))).map((row) => [row.id, row]));

    const results: ResponseResult[] = [];
    const seen = new Set<string>();
    for (const item of responses) {
      const base = { eventId: item.eventId, doseId: item.doseId };
      const dose = doses.get(item.doseId);
      const prior = known.get(item.eventId);
      if (prior || seen.has(item.eventId)) {
        if (prior && (prior.patientId !== access.patientId || prior.doseId !== item.doseId)) {
          results.push({ ...base, ok: false, code: "EVENT_ID_CONFLICT", message: "Cet identifiant de réponse est déjà utilisé." });
        } else {
          results.push(dose ? { ...base, ok: true, duplicate: true, status: dose.status, delayMinutes: dose.delayMinutes, snoozeCount: dose.snoozeCount } : { ...base, ok: false, code: "NOT_FOUND", message: "Prise introuvable." });
        }
        continue;
      }
      seen.add(item.eventId);
      if (!dose) { results.push({ ...base, ok: false, code: "NOT_FOUND", message: "Prise introuvable." }); continue; }

      const receivedAt = new Date();
      const decision = decideResponse(dose, { type: item.type, deviceTime: new Date(item.deviceTime), reasonCount: item.reasons.length }, receivedAt);
      if (!decision.ok) { results.push({ ...base, ok: false, code: decision.code, message: decision.message, status: dose.status }); continue; }

      const statusChanged = decision.status !== dose.status;
      const statements: BatchItem<"pg">[] = [
        // Écriture conditionnelle : si une autre réponse est passée entre-temps, rien ne change.
        db.update(scheduledDose).set({
          status: decision.status, respondedAt: decision.respondedAt, delayMinutes: decision.delayMinutes, snoozeCount: decision.snoozeCount,
          updatedAt: receivedAt, ...(statusChanged ? { statusChangedAt: receivedAt } : {}),
        }).where(and(eq(scheduledDose.id, dose.id), eq(scheduledDose.status, dose.status), eq(scheduledDose.snoozeCount, dose.snoozeCount))),
        db.insert(doseEvent).values({
          id: item.eventId, scheduledDoseId: dose.id, patientId: access.patientId, etablissementId: dose.etablissementId, type: item.type,
          deviceTime: new Date(item.deviceTime), receivedAt, source: item.source, resultingStatus: decision.status, actorUserId,
        }).onConflictDoNothing(),
      ];
      if (item.reasons.length) {
        statements.push(db.insert(doseEventReason).values(item.reasons.map((reason) => ({ doseEventId: item.eventId, code: reason.code, detail: reason.detail || null }))).onConflictDoNothing());
      }
      await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);

      doses.set(dose.id, { ...dose, status: decision.status, snoozeCount: decision.snoozeCount, delayMinutes: decision.delayMinutes });
      results.push({ ...base, ok: true, status: decision.status, delayMinutes: decision.delayMinutes, snoozeCount: decision.snoozeCount });
    }
    // Une prise renseignée peut lever une alerte (reprise du traitement) ou en déclencher une (non-prise d'affilée).
    if (results.some((result, index) => result.ok && !("duplicate" in result) && responses[index]?.type !== "SNOOZED")) {
      await evaluatePatientAlertsSafely([access.patientId]);
    }
    return res.status(200).json({ success: results.every((result) => result.ok), results });
  } catch (error) {
    console.error("Impossible d'enregistrer les réponses.", error);
    return res.status(500).json({ success: false, message: "Impossible d'enregistrer vos réponses." });
  }
};

/** Fuseau horaire de l'appareil du patient. S'il change (voyage), les prises futures sont recalculées à l'heure locale. */
export const updateMyTimeZone = async (req: Request<{}, {}, { timeZone: string }>, res: Response<unknown, Locals>) => {
  try {
    const timeZone = req.body.timeZone;
    if (!isValidTimeZone(timeZone)) return res.status(400).json({ success: false, message: "Fuseau horaire inconnu." });
    const [profile] = await db.select({ id: patient.id, timeZone: patient.timeZone }).from(patient).where(eq(patient.userId, res.locals.user!.id)).limit(1);
    if (!profile) return res.status(404).json({ success: false, message: "Profil patient introuvable." });
    if (profile.timeZone === timeZone) return res.status(200).json({ success: true, changed: false, timeZone });

    await db.update(patient).set({ timeZone }).where(eq(patient.id, profile.id));
    const active = await db.select({ id: prescription.id }).from(prescription).where(and(eq(prescription.patientId, profile.id), eq(prescription.status, "ACTIVE")));
    for (const row of active) await syncPrescriptionDosesSafely(row.id);
    return res.status(200).json({ success: true, changed: true, timeZone });
  } catch (error) {
    console.error("Impossible de mettre à jour le fuseau horaire.", error);
    return res.status(500).json({ success: false, message: "Impossible de mettre à jour le fuseau horaire." });
  }
};
