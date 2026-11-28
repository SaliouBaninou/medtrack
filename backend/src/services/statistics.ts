import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { alert, etablissement, patient, patientOtherIntake, scheduledDose, sideEffectReport, treatmentLineChange } from "../db/schema.js";
import { virologyByPatient } from "./hiv-labs.js";
import { aggregateIndicators, indicatorsBy, retentionSummary, type PatientFacts } from "./statistics.rules.js";
import { leavesCare } from "./care-status.rules.js";

export * from "./statistics.rules.js";

const DAY = 24 * 60 * 60_000;
export type StatisticsScope = { etablissementId?: string | undefined; province?: string | undefined };

/** Patients rattachés à un établissement (comptes supprimés exclus), avec leur province. */
const loadScopePatients = (scope: StatisticsScope) =>
  db.select({ patientId: patient.id, etablissementId: patient.etablissementId, province: etablissement.province, careStatus: patient.careStatus })
    .from(patient).innerJoin(etablissement, eq(patient.etablissementId, etablissement.id))
    .where(and(
      isNull(patient.anonymizedAt), isNotNull(patient.etablissementId),
      scope.etablissementId ? eq(patient.etablissementId, scope.etablissementId) : undefined,
      scope.province ? eq(etablissement.province, scope.province as "ESTUAIRE") : undefined,
    ));

/** Un fait par patient : ligne ARV, observance 30 jours, virologie, prises déclarées, effets indésirables, alertes. */
export const loadPatientFacts = async (scope: StatisticsScope, now = new Date()): Promise<PatientFacts[]> => {
  // Indicateurs actuels sur les patients suivis seulement (actifs ou perdus de vue) : un patient décédé ou transféré ne fausse plus les taux.
  const patients = (await loadScopePatients(scope)).filter((row) => !leavesCare(row.careStatus));
  const ids = patients.map((row) => row.patientId);
  if (!ids.length) return [];
  const since30 = new Date(now.getTime() - 30 * DAY);
  const done = sql`${scheduledDose.status} IN ('TAKEN', 'TAKEN_LATE')`;
  const evaluated = sql`${scheduledDose.status} IN ('TAKEN', 'TAKEN_LATE', 'NOT_TAKEN', 'MISSED')`;
  const [lines, doses, virology, intakes, sideEffects, alerts] = await Promise.all([
    db.select({ patientId: treatmentLineChange.patientId, fromLine: treatmentLineChange.fromLine, toLine: treatmentLineChange.toLine, createdAt: treatmentLineChange.createdAt })
      .from(treatmentLineChange).where(inArray(treatmentLineChange.patientId, ids)).orderBy(asc(treatmentLineChange.createdAt)),
    db.select({ patientId: scheduledDose.patientId, done: sql<number>`count(*) FILTER (WHERE ${done})::int`, evaluated: sql<number>`count(*) FILTER (WHERE ${evaluated})::int` })
      .from(scheduledDose).where(and(inArray(scheduledDose.patientId, ids), gte(scheduledDose.scheduledAt, since30), lte(scheduledDose.scheduledAt, now)))
      .groupBy(scheduledDose.patientId),
    virologyByPatient(ids, now.toISOString().slice(0, 10)),
    db.selectDistinct({ patientId: patientOtherIntake.patientId, category: patientOtherIntake.category })
      .from(patientOtherIntake).where(and(inArray(patientOtherIntake.patientId, ids), isNull(patientOtherIntake.stoppedOn))),
    db.select({ patientId: sideEffectReport.patientId, count: sql<number>`count(*)::int` })
      .from(sideEffectReport).where(and(inArray(sideEffectReport.patientId, ids), gte(sideEffectReport.createdAt, since30))).groupBy(sideEffectReport.patientId),
    db.select({ patientId: alert.patientId, count: sql<number>`count(*)::int` })
      .from(alert).where(and(inArray(alert.patientId, ids), ne(alert.status, "RESOLVED"))).groupBy(alert.patientId),
  ]);
  return patients.map((row) => {
    const history = lines.filter((line) => line.patientId === row.patientId);
    const dose = doses.find((item) => item.patientId === row.patientId);
    return {
      patientId: row.patientId, etablissementId: row.etablissementId!, province: row.province,
      arvLine: history.at(-1)?.toLine ?? null,
      changedLine: history.some((line) => line.fromLine !== null),
      done30: dose?.done ?? 0, evaluated30: dose?.evaluated ?? 0,
      virology: virology.get(row.patientId)!,
      intakeCategories: intakes.filter((item) => item.patientId === row.patientId).map((item) => item.category),
      sideEffects30: sideEffects.find((item) => item.patientId === row.patientId)?.count ?? 0,
      activeAlerts: alerts.find((item) => item.patientId === row.patientId)?.count ?? 0,
    };
  });
};

/** Observance mois par mois (6 derniers mois) de la population du périmètre. */
export const monthlyAdherence = async (scope: StatisticsScope, now = new Date()) => {
  const patients = await loadScopePatients(scope);
  if (!patients.length) return [];
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const month = sql<string>`to_char(${scheduledDose.localDate}::date, 'YYYY-MM')`;
  const rows = await db.select({
    month,
    done: sql<number>`count(*) FILTER (WHERE ${scheduledDose.status} IN ('TAKEN', 'TAKEN_LATE'))::int`,
    evaluated: sql<number>`count(*) FILTER (WHERE ${scheduledDose.status} IN ('TAKEN', 'TAKEN_LATE', 'NOT_TAKEN', 'MISSED'))::int`,
    patients: sql<number>`count(DISTINCT ${scheduledDose.patientId})::int`,
  }).from(scheduledDose)
    .where(and(inArray(scheduledDose.patientId, patients.map((row) => row.patientId)), gte(scheduledDose.scheduledAt, start), lte(scheduledDose.scheduledAt, now)))
    .groupBy(month).orderBy(month);
  return rows.map((row) => ({ ...row, rate: row.patients >= 5 && row.evaluated ? row.done / row.evaluated : null }));
};

export const buildStatistics = async (scope: StatisticsScope, withBreakdown: boolean) => {
  const [facts, monthly, etablissements, scopePatients] = await Promise.all([
    loadPatientFacts(scope), monthlyAdherence(scope),
    db.select({ id: etablissement.id, name: etablissement.name, province: etablissement.province, city: etablissement.city }).from(etablissement),
    loadScopePatients(scope),
  ]);
  const names = new Map(etablissements.map((item) => [item.id, item]));
  return {
    indicators: aggregateIndicators(facts),
    retention: retentionSummary(scopePatients.map((row) => row.careStatus)),
    monthly,
    byProvince: withBreakdown ? indicatorsBy(facts, (item) => item.province ?? "NON_RENSEIGNEE") : [],
    byEtablissement: withBreakdown
      ? indicatorsBy(facts, (item) => item.etablissementId).map((group) => ({ ...group, name: names.get(group.key)?.name ?? "Établissement", province: names.get(group.key)?.province ?? null, city: names.get(group.key)?.city ?? null }))
      : [],
    etablissementsWithoutProvince: withBreakdown ? etablissements.filter((item) => !item.province).map((item) => item.name) : [],
  };
};
