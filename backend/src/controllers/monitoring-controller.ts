import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "../db/index.js";
import { auditPatientRead, auditStatement } from "../services/audit.js";
import { lineStatistics } from "../services/treatment-line.rules.js";
import { virologyByPatient, virologyStatistics } from "../services/hiv-labs.js";
import {
  alert, alertEvent, treatmentLineChange, doseEvent, doseEventReason, medication, patient, prescription, prescriptionItem,
  scheduledDose, sideEffectReport, user,
} from "../db/schema.js";
import type { AuthenticatedLocals } from "../middleware/authentication.js";
import { dailySeries, failureStreak, sideEffectAlertSeverity, summarize } from "../services/adherence.rules.js";
import { loadDoseFacts } from "../services/alerts.js";
import { addDays, DEFAULT_TIME_ZONE, isValidTimeZone, localDateOf } from "../services/dose-schedule.js";
import { loadDoctorProfile, loadPatientAccess } from "../services/patient-access.js";
import { appointmentCountsForPatients } from "../services/appointments.js";
import { appointment } from "../db/schema.js";
import { leavesCare } from "../services/care-status.rules.js";
import { ltfuSuggestionsFor } from "../services/care-status.js";
import type { AlertActionInput, SideEffectInput } from "../zod-schema/monitoring.js";

type Locals = Partial<AuthenticatedLocals> & { validatedQuery?: Record<string, unknown> };
const DAY = 24 * 60 * 60_000;
const notFound = { success: false, message: "Patient introuvable ou non suivi par vous." };
const fail = (res: Response, message: string, error: unknown) => {
  console.error(message, error);
  return res.status(500).json({ success: false, message });
};
const audit = (patientId: string, actorUserId: string, action: string, entityType: string, entityId: string, etablissementId: string | null = null) =>
  auditStatement({ patientId, actorUserId, action, entityType, entityId, etablissementId });

/* ---------- Observance (F19, F20) ---------- */

/** Observance d'un patient : résumé 7 jours et sur la période, courbe par jour, série en cours, motifs de non-prise. */
export const getPatientAdherence = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "ADHERENCE");
    const days = Number(res.locals.validatedQuery?.days ?? 30);
    const now = new Date();
    const [profile] = await db.select({ timeZone: patient.timeZone }).from(patient).where(eq(patient.id, access.patientId)).limit(1);
    const timeZone = profile && isValidTimeZone(profile.timeZone) ? profile.timeZone : DEFAULT_TIME_ZONE;
    const today = localDateOf(now, timeZone);
    const dates = Array.from({ length: days }, (_, index) => addDays(today, index - days + 1));

    const facts = await loadDoseFacts(access.patientId, Math.max(days, 30), now);
    const inPeriod = facts.filter((fact) => fact.localDate >= dates[0]!);
    const week = facts.filter((fact) => fact.scheduledAt.getTime() >= now.getTime() - 7 * DAY);

    const reasons = await db.select({ code: doseEventReason.code, count: sql<number>`count(*)::int` })
      .from(doseEventReason).innerJoin(doseEvent, eq(doseEventReason.doseEventId, doseEvent.id))
      .where(and(eq(doseEvent.patientId, access.patientId), eq(doseEvent.resultingStatus, "NOT_TAKEN"), gte(doseEvent.receivedAt, new Date(now.getTime() - days * DAY))))
      .groupBy(doseEventReason.code).orderBy(desc(sql`count(*)`));

    // Assiduité aux rendez-vous sur la même période : un critère d'observance distinct des prises (jamais déduit de la biologie).
    const [attendance] = await db.select({
      completed: sql<number>`count(*) FILTER (WHERE ${appointment.status} = 'COMPLETED')::int`,
      missed: sql<number>`count(*) FILTER (WHERE ${appointment.status} = 'MISSED')::int`,
    }).from(appointment).where(and(eq(appointment.patientId, access.patientId), gte(appointment.scheduledAt, new Date(now.getTime() - days * DAY)), access.etablissementFilter ? eq(appointment.etablissementId, access.etablissementFilter) : undefined));
    const [nextAppointment] = await db.select({ scheduledAt: appointment.scheduledAt, type: appointment.type }).from(appointment)
      .where(and(eq(appointment.patientId, access.patientId), eq(appointment.status, "SCHEDULED"), gte(appointment.scheduledAt, now), access.etablissementFilter ? eq(appointment.etablissementId, access.etablissementFilter) : undefined))
      .orderBy(appointment.scheduledAt).limit(1);

    return res.status(200).json({
      success: true, days, timeZone,
      appointments: { completed: attendance?.completed ?? 0, missed: attendance?.missed ?? 0, next: nextAppointment ?? null },
      week: summarize(week),
      period: summarize(inPeriod),
      streak: failureStreak(facts),
      daily: dailySeries(inPeriod, dates),
      reasons,
    });
  } catch (error) {
    return fail(res, "Impossible de calculer l'observance.", error);
  }
};

/* ---------- Effets indésirables déclarés (F18) ---------- */

export const listSideEffects = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient", "doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "SIDE_EFFECTS");
    const reports = await db.select({ report: sideEffectReport, medicationName: medication.brandName, reviewerName: user.name })
      .from(sideEffectReport)
      .leftJoin(medication, eq(sideEffectReport.medicationId, medication.id))
      .leftJoin(user, eq(sideEffectReport.reviewedByUserId, user.id))
      .where(and(eq(sideEffectReport.patientId, access.patientId), access.etablissementFilter ? eq(sideEffectReport.etablissementId, access.etablissementFilter) : undefined))
      .orderBy(desc(sideEffectReport.createdAt)).limit(100);
    return res.status(200).json({ success: true, reports: reports.map(({ report, medicationName, reviewerName }) => ({ ...report, medicationName, reviewerName })) });
  } catch (error) {
    return fail(res, "Impossible de charger les effets indésirables.", error);
  }
};

/** Déclaration par le patient : crée aussi une alerte pour le médecin, plus ou moins grave selon la gravité ressentie. */
export const createSideEffect = async (req: Request<{ patientId: string }, {}, SideEffectInput>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["patient"]);
    if (!access.allowed || access.as !== "patient") return res.status(404).json(notFound);
    if (!access.etablissementId) return res.status(409).json({ success: false, message: "Associez d'abord votre compte à votre médecin." });
    const body = req.body;

    let medicationId = body.medicationId ?? null;
    let scheduledDoseId: string | null = null;
    if (body.doseId) {
      const [dose] = await db.select({ id: scheduledDose.id, medicationId: scheduledDose.medicationId }).from(scheduledDose)
        .where(and(eq(scheduledDose.id, body.doseId), eq(scheduledDose.patientId, access.patientId))).limit(1);
      if (!dose) return res.status(400).json({ success: false, message: "Prise introuvable." });
      scheduledDoseId = dose.id;
      medicationId = dose.medicationId;
    } else if (medicationId) {
      // Le médicament doit faire partie des traitements prescrits à ce patient.
      const [prescribed] = await db.select({ id: prescriptionItem.id }).from(prescriptionItem)
        .innerJoin(prescription, eq(prescriptionItem.prescriptionId, prescription.id))
        .where(and(eq(prescription.patientId, access.patientId), eq(prescriptionItem.medicationId, medicationId))).limit(1);
      if (!prescribed) return res.status(400).json({ success: false, message: "Ce médicament ne fait pas partie de vos traitements." });
    }

    const [medicationRow] = medicationId ? await db.select({ name: medication.brandName }).from(medication).where(eq(medication.id, medicationId)).limit(1) : [];
    const reportId = randomUUID();
    const alertId = randomUUID();
    const severityLabel = { MILD: "léger", MODERATE: "modéré", SEVERE: "sévère" }[body.severity];
    const title = `Effet indésirable ${severityLabel}${medicationRow ? ` (${medicationRow.name})` : ""}`;
    await db.batch([
      db.insert(sideEffectReport).values({
        id: reportId, patientId: access.patientId, etablissementId: access.etablissementId, medicationId, scheduledDoseId,
        description: body.description, severity: body.severity, startedOn: body.startedOn ?? null, createdByUserId: res.locals.user!.id,
      }),
      db.insert(alert).values({
        id: alertId, patientId: access.patientId, etablissementId: access.etablissementId, type: "SIDE_EFFECT",
        severity: sideEffectAlertSeverity(body.severity), title, message: body.description.slice(0, 500), sideEffectReportId: reportId,
        data: { severity: body.severity, medicationId },
      }),
      db.insert(alertEvent).values({ alertId, action: "CREATED", note: title }),
    ]);
    return res.status(201).json({ success: true, message: "Votre déclaration a été transmise à votre médecin.", reportId });
  } catch (error) {
    return fail(res, "Impossible d'enregistrer la déclaration.", error);
  }
};

/** Le médecin a pris connaissance de la déclaration : elle est marquée examinée et son alerte est levée. */
export const reviewSideEffect = async (req: Request<{ patientId: string; reportId: string }, {}, { note?: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor"]);
    if (!access.allowed || access.as !== "doctor") return res.status(404).json(notFound);
    const [report] = await db.select().from(sideEffectReport)
      .where(and(eq(sideEffectReport.id, req.params.reportId), eq(sideEffectReport.patientId, access.patientId), eq(sideEffectReport.etablissementId, access.etablissementId))).limit(1);
    if (!report) return res.status(404).json({ success: false, message: "Déclaration introuvable." });
    if (report.status === "REVIEWED") return res.status(200).json({ success: true, message: "Déclaration déjà examinée." });

    const now = new Date();
    const actor = res.locals.user!.id;
    const note = req.body.note || null;
    const [linked] = await db.select({ id: alert.id, status: alert.status }).from(alert).where(eq(alert.sideEffectReportId, report.id)).limit(1);
    const statements: BatchItem<"pg">[] = [
      db.update(sideEffectReport).set({ status: "REVIEWED", reviewedByUserId: actor, reviewedAt: now, doctorNote: note }).where(eq(sideEffectReport.id, report.id)),
      audit(access.patientId, actor, "REVIEW", "SIDE_EFFECT", report.id, access.etablissementId),
    ];
    if (linked && linked.status !== "RESOLVED") {
      statements.push(db.update(alert).set({ status: "RESOLVED", resolvedAt: now, resolvedByUserId: actor, resolutionNote: note ?? "Déclaration examinée.", updatedAt: now }).where(eq(alert.id, linked.id)));
      statements.push(db.insert(alertEvent).values({ alertId: linked.id, action: "RESOLVED", actorUserId: actor, note: note ?? "Déclaration examinée." }));
    }
    await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
    return res.status(200).json({ success: true, message: "Déclaration marquée comme examinée." });
  } catch (error) {
    return fail(res, "Impossible de mettre à jour la déclaration.", error);
  }
};

/* ---------- Alertes (F21 à F23) ---------- */

const severityOrder = sql`CASE ${alert.severity} WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END`;
const statusFilter = (status: string) =>
  status === "ACTIVE" ? ne(alert.status, "RESOLVED") : eq(alert.status, status as "OPEN" | "ACKNOWLEDGED" | "RESOLVED");

const loadActiveDoctor = async (res: Response<unknown, Locals>) => {
  const profile = await loadDoctorProfile(res.locals.user!.id);
  if (!profile || profile.status !== "active") {
    res.status(403).json({ success: false, message: "Un profil médecin actif est requis." });
    return null;
  }
  return profile;
};

/** Alertes des patients suivis par le médecin connecté. */
export const listAlerts = async (_req: Request, res: Response<unknown, Locals>) => {
  try {
    const profile = await loadActiveDoctor(res);
    if (!profile) return;
    const rows = await db.select({ alert, patientName: user.name })
      .from(alert).innerJoin(patient, eq(alert.patientId, patient.id)).innerJoin(user, eq(patient.userId, user.id))
      .where(and(eq(patient.doctorId, profile.id), eq(alert.etablissementId, profile.etablissementId), statusFilter(String(res.locals.validatedQuery?.status ?? "ACTIVE"))))
      .orderBy(severityOrder, desc(alert.createdAt)).limit(200);
    return res.status(200).json({ success: true, alerts: rows.map((row) => ({ ...row.alert, patientName: row.patientName })) });
  } catch (error) {
    return fail(res, "Impossible de charger les alertes.", error);
  }
};

export const listPatientAlerts = async (req: Request<{ patientId: string }>, res: Response<unknown, Locals>) => {
  try {
    const access = await loadPatientAccess(res.locals.user!, req.params.patientId, ["doctor", "intern", "psychologist"]);
    if (!access.allowed) return res.status(404).json(notFound);
    void auditPatientRead(access, res.locals.user, "ALERTS");
    const rows = await db.select().from(alert)
      .where(and(eq(alert.patientId, access.patientId), access.etablissementFilter ? eq(alert.etablissementId, access.etablissementFilter) : undefined))
      .orderBy(desc(alert.createdAt)).limit(100);
    return res.status(200).json({ success: true, alerts: rows });
  } catch (error) {
    return fail(res, "Impossible de charger les alertes.", error);
  }
};

/** Prendre en charge (OPEN → ACKNOWLEDGED) ou clôturer (→ RESOLVED) une alerte, avec une note facultative. */
export const updateAlert = async (req: Request<{ alertId: string }, {}, AlertActionInput>, res: Response<unknown, Locals>) => {
  try {
    const profile = await loadActiveDoctor(res);
    if (!profile) return;
    const [row] = await db.select({ alert, patientDoctorId: patient.doctorId }).from(alert).innerJoin(patient, eq(alert.patientId, patient.id))
      .where(and(eq(alert.id, req.params.alertId), eq(alert.etablissementId, profile.etablissementId))).limit(1);
    if (!row || row.patientDoctorId !== profile.id) return res.status(404).json({ success: false, message: "Alerte introuvable." });
    const current = row.alert;
    const { action, note } = req.body;
    if (current.status === "RESOLVED" || (action === "ACKNOWLEDGE" && current.status !== "OPEN")) {
      return res.status(409).json({ success: false, message: current.status === "RESOLVED" ? "Cette alerte est déjà clôturée." : "Cette alerte est déjà prise en charge." });
    }
    const now = new Date();
    const actor = res.locals.user!.id;
    const statements: BatchItem<"pg">[] = [
      action === "ACKNOWLEDGE"
        ? db.update(alert).set({ status: "ACKNOWLEDGED", acknowledgedAt: now, acknowledgedByUserId: actor, updatedAt: now }).where(eq(alert.id, current.id))
        : db.update(alert).set({ status: "RESOLVED", resolvedAt: now, resolvedByUserId: actor, resolutionNote: note || null, updatedAt: now }).where(eq(alert.id, current.id)),
      db.insert(alertEvent).values({ alertId: current.id, action: action === "ACKNOWLEDGE" ? "ACKNOWLEDGED" : "RESOLVED", actorUserId: actor, note: note || null }),
      audit(current.patientId, actor, action, "ALERT", current.id, current.etablissementId),
    ];
    // Clôturer une alerte d'effet indésirable vaut examen de la déclaration.
    if (action === "RESOLVE" && current.sideEffectReportId) {
      statements.push(db.update(sideEffectReport).set({ status: "REVIEWED", reviewedByUserId: actor, reviewedAt: now, doctorNote: note || null })
        .where(and(eq(sideEffectReport.id, current.sideEffectReportId), eq(sideEffectReport.status, "NEW"))));
    }
    await db.batch(statements as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
    return res.status(200).json({ success: true, message: action === "ACKNOWLEDGE" ? "Alerte prise en charge." : "Alerte clôturée." });
  } catch (error) {
    return fail(res, "Impossible de mettre à jour l'alerte.", error);
  }
};

/* ---------- Tableau de bord du médecin (F24) ---------- */

const severityRank = { HIGH: 2, MEDIUM: 1, LOW: 0 } as const;
const ratio = (done: number, evaluated: number) => evaluated ? done / evaluated : null;

export const getDoctorDashboard = async (_req: Request, res: Response<unknown, Locals>) => {
  try {
    const profile = await loadActiveDoctor(res);
    if (!profile) return;
    const now = new Date();
    const since7 = new Date(now.getTime() - 7 * DAY).toISOString();
    const since30 = new Date(now.getTime() - 30 * DAY);

    const everyone = await db.select({ id: patient.id, name: user.name, email: user.email, careStatus: patient.careStatus })
      .from(patient).innerJoin(user, eq(patient.userId, user.id))
      .where(and(eq(patient.doctorId, profile.id), eq(patient.etablissementId, profile.etablissementId), isNull(patient.anonymizedAt)));
    // Tableau de bord = patients suivis (actifs ou perdus de vue) ; les sorties du suivi sont seulement comptées.
    const patients = everyone.filter((item) => !leavesCare(item.careStatus));
    const outOfCare = everyone.length - patients.length;
    const ids = patients.map((item) => item.id);
    // Brouillons d'ordonnance à valider, pour tous les patients du médecin.
    const drafts = await db.select({ id: prescription.id, patientId: prescription.patientId, createdAt: prescription.createdAt, renewedFromId: prescription.renewedFromId, patientName: user.name })
      .from(prescription).innerJoin(patient, eq(prescription.patientId, patient.id)).innerJoin(user, eq(patient.userId, user.id))
      .where(and(eq(prescription.doctorId, profile.id), eq(prescription.etablissementId, profile.etablissementId), eq(prescription.status, "DRAFT")))
      .orderBy(desc(prescription.createdAt)).limit(50);
    if (!ids.length) {
      return res.status(200).json({ success: true, outOfCare, drafts, ltfu: [], kpis: { patients: 0, treated: 0, activeAlerts: 0, highAlerts: 0, newSideEffects: 0, adherence7: null, appointments: { upcoming7: 0, toClose: 0, missed30: 0 } }, lines: lineStatistics([]), virology: virologyStatistics([]), patients: [], alerts: [], sideEffects: [] });
    }

    const done = sql`${scheduledDose.status} IN ('TAKEN', 'TAKEN_LATE')`;
    const evaluated = sql`${scheduledDose.status} IN ('TAKEN', 'TAKEN_LATE', 'NOT_TAKEN', 'MISSED')`;
    const recent = sql`${scheduledDose.scheduledAt} >= ${since7}::timestamptz`;
    const [stats, activeAlerts, treatments, sideEffects, lineHistory] = await Promise.all([
      db.select({
        patientId: scheduledDose.patientId,
        done7: sql<number>`count(*) FILTER (WHERE ${done} AND ${recent})::int`,
        evaluated7: sql<number>`count(*) FILTER (WHERE ${evaluated} AND ${recent})::int`,
        done30: sql<number>`count(*) FILTER (WHERE ${done})::int`,
        evaluated30: sql<number>`count(*) FILTER (WHERE ${evaluated})::int`,
        lastResponseAt: sql<string | null>`max(${scheduledDose.respondedAt})`,
      }).from(scheduledDose)
        .where(and(inArray(scheduledDose.patientId, ids), gte(scheduledDose.scheduledAt, since30), lte(scheduledDose.scheduledAt, now)))
        .groupBy(scheduledDose.patientId),
      db.select().from(alert).where(and(inArray(alert.patientId, ids), eq(alert.etablissementId, profile.etablissementId), ne(alert.status, "RESOLVED")))
        .orderBy(severityOrder, desc(alert.createdAt)),
      db.select({ patientId: prescription.patientId, count: sql<number>`count(*)::int` }).from(prescription)
        .where(and(inArray(prescription.patientId, ids), eq(prescription.status, "ACTIVE"))).groupBy(prescription.patientId),
      db.select({ report: sideEffectReport, medicationName: medication.brandName }).from(sideEffectReport)
        .leftJoin(medication, eq(sideEffectReport.medicationId, medication.id))
        .where(and(inArray(sideEffectReport.patientId, ids), eq(sideEffectReport.etablissementId, profile.etablissementId), eq(sideEffectReport.status, "NEW")))
        .orderBy(desc(sideEffectReport.createdAt)).limit(20),
      // Lignes ARV (F07, F27) : historique des patients suivis, dans l'établissement du médecin.
      db.select({ patientId: treatmentLineChange.patientId, fromLine: treatmentLineChange.fromLine, toLine: treatmentLineChange.toLine, reason: treatmentLineChange.reason, createdAt: treatmentLineChange.createdAt })
        .from(treatmentLineChange).where(and(inArray(treatmentLineChange.patientId, ids), eq(treatmentLineChange.etablissementId, profile.etablissementId))),
    ]);
    const [virology, appointmentCounts, ltfuSuggestions] = await Promise.all([virologyByPatient(ids), appointmentCountsForPatients(ids), ltfuSuggestionsFor(patients)]);
    const lineOf = new Map<string, { line: number; at: Date }>();
    for (const row of lineHistory) {
      const known = lineOf.get(row.patientId);
      if (!known || row.createdAt >= known.at) lineOf.set(row.patientId, { line: row.toLine, at: row.createdAt });
    }

    const nameOf = new Map(patients.map((item) => [item.id, item.name]));
    const rows = patients.map((item) => {
      const stat = stats.find((entry) => entry.patientId === item.id);
      const alerts = activeAlerts.filter((entry) => entry.patientId === item.id);
      const highest = alerts.reduce<keyof typeof severityRank | null>((max, entry) => !max || severityRank[entry.severity] > severityRank[max] ? entry.severity : max, null);
      return {
        id: item.id, name: item.name, email: item.email,
        adherence7: ratio(stat?.done7 ?? 0, stat?.evaluated7 ?? 0), evaluated7: stat?.evaluated7 ?? 0,
        adherence30: ratio(stat?.done30 ?? 0, stat?.evaluated30 ?? 0), evaluated30: stat?.evaluated30 ?? 0,
        lastResponseAt: stat?.lastResponseAt ?? null,
        activeTreatments: treatments.find((entry) => entry.patientId === item.id)?.count ?? 0,
        activeAlerts: alerts.length, highestSeverity: highest,
        arvLine: lineOf.get(item.id)?.line ?? null,
        viralLoad: (() => {
          const vl = virology.get(item.id)?.summary.viralLoad;
          return vl ? { status: vl.status, value: vl.latest?.value ?? null, sampledOn: vl.latest?.sampledOn ?? null, overdue: vl.overdue, failureSuspected: vl.failureSuspected } : null;
        })(),
      };
    });
    // Les patients à risque d'abord : gravité de l'alerte la plus haute, puis observance la plus basse.
    rows.sort((a, b) =>
      (b.highestSeverity ? severityRank[b.highestSeverity] + 1 : 0) - (a.highestSeverity ? severityRank[a.highestSeverity] + 1 : 0)
      || (a.adherence7 ?? 2) - (b.adherence7 ?? 2)
      || a.name.localeCompare(b.name, "fr"));

    const measured = rows.filter((item) => item.adherence7 !== null);
    return res.status(200).json({
      success: true,
      kpis: {
        patients: rows.length,
        treated: rows.filter((item) => item.activeTreatments > 0).length,
        activeAlerts: activeAlerts.length,
        highAlerts: activeAlerts.filter((item) => item.severity === "HIGH").length,
        newSideEffects: sideEffects.length,
        adherence7: measured.length ? measured.reduce((sum, item) => sum + item.adherence7!, 0) / measured.length : null,
        appointments: appointmentCounts,
      },
      outOfCare,
      drafts,
      // Suggestions « perdu de vue » (définition OMS), jamais appliquées automatiquement.
      ltfu: [...ltfuSuggestions.entries()].map(([patientId, suggestion]) => ({ patientId, patientName: nameOf.get(patientId) ?? "", ...suggestion })).sort((a, b) => b.days - a.days),
      lines: lineStatistics(lineHistory),
      virology: virologyStatistics([...virology.values()]),
      patients: rows,
      alerts: activeAlerts.slice(0, 50).map((item) => ({ ...item, patientName: nameOf.get(item.patientId) ?? "" })),
      sideEffects: sideEffects.map(({ report, medicationName }) => ({ ...report, medicationName, patientName: nameOf.get(report.patientId) ?? "" })),
    });
  } catch (error) {
    return fail(res, "Impossible de charger le tableau de bord.", error);
  }
};
